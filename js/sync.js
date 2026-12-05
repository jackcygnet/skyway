// Skyway app · keeping this device and the brain in step.
// Sends waiting changes, then downloads everything that changed since the
// last change number this device saw, page by page.

import * as store from './store.js';
import { authed, call, ping, BrainError } from './brain.js';

const status = { state: 'idle', message: '', lastError: '', lostEdits: 0 };
const listeners = new Set();
let running = null;
let again = false;
let soonTimer = null;
let retryTimer = null;
let retryDelay = 30000;
let lastPending = 0;
let onDisconnect = () => {};

export function connected() {
  return !!(store.meta('deviceId') && store.meta('key') && store.meta('brainUrl'));
}

function creds() {
  return { brainUrl: store.meta('brainUrl'), deviceId: store.meta('deviceId'), key: store.meta('key') };
}

export function syncStatus() {
  return Object.assign({}, status, {
    pending: store.pendingCount(),
    failed: store.failedEntries().length,
    lastSync: store.meta('lastSyncAt') || null
  });
}

export function onStatus(fn) { listeners.add(fn); return () => listeners.delete(fn); }

function setStatus(patch) {
  Object.assign(status, patch);
  listeners.forEach((fn) => { try { fn(); } catch (err) { console.error(err); } });
}

/** Runs once a change is saved, after a short pause so quick edits go together. */
export function syncSoon(ms) {
  clearTimeout(soonTimer);
  soonTimer = setTimeout(() => { syncNow(); }, ms === undefined ? 1500 : ms);
}

export function syncNow(opts) {
  if (!connected()) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    let full = !!(opts && opts.full);
    try {
      let rounds = 0;
      do {
        again = false;
        await runOnce(full);
        full = false;
        rounds++;
      } while (again && rounds < 20);
      retryDelay = 30000;
    } catch (err) {
      handleError(err);
    } finally {
      running = null;
    }
  })();
  return running;
}

async function runOnce(full) {
  setStatus({ state: 'syncing', message: '' });
  // A version of the app that keeps a new kind of data (step 6: past history) downloads everything once.
  const tables = store.TABLES.join(',');
  const since = full || store.meta('tables') !== tables ? 0 : (store.meta('since') || 0);
  const batch = store.outboxEntries().filter((e) => !e.failed).slice(0, 400);
  const changes = {};
  batch.forEach((e) => { (changes[e.t] = changes[e.t] || []).push(e.r); });

  let res = await authed(creds(), 'sync', { since, changes, limit: 1000 }, 120000);
  const claude = res.claude;
  const recordings = res.recordings;
  const known = store.meta('brainId');
  if (known && res.brainId && known !== res.brainId) {
    // A different brain answered (the Sheet was rebuilt). Start over from it.
    await store.settle(batch, res.results.rejected);
    await store.setMeta({ brainId: res.brainId, since: 0 });
    again = true;
    return;
  }
  const settled = await store.settle(batch, res.results.rejected);
  await store.applyServer(res.changes, { reset: since === 0 || !!res.reset });
  let rev = res.rev;
  let pages = 0;
  while (res.more && pages < 200) {
    res = await authed(creds(), 'sync', { since: rev, changes: {}, limit: 1000 }, 120000);
    await store.applyServer(res.changes);
    rev = res.rev;
    pages++;
  }
  await store.setMeta({
    since: rev,
    tables,
    brainId: res.brainId,
    brainVersion: res.version,
    lastSyncAt: new Date().toISOString(),
    // Step 8: whether Claude summaries are on, and how your desktop last reported.
    claude: claude || undefined,
    claudeAt: claude ? new Date().toISOString() : undefined,
    // Step 9: the same for meeting recordings.
    recordings: recordings || undefined,
    recordingsAt: recordings ? new Date().toISOString() : undefined
  });
  await flushClaudeFinishes();
  if (batch.length >= 400 || store.pendingCount() > 0) again = true;
  setStatus({
    state: 'idle', message: '', lastError: '',
    lostEdits: status.lostEdits + (settled.lost || 0)
  });
}

function handleError(err) {
  const code = err && err.code;
  if (code === 'revoked' || code === 'unauthorized') {
    setStatus({ state: 'disconnected', message: err.message });
    onDisconnect(code, err.message);
    return;
  }
  if (code === 'offline') {
    setStatus({ state: 'offline', message: err.message });
  } else {
    setStatus({ state: 'error', message: err.message || String(err), lastError: code || 'error' });
  }
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => { syncNow(); }, retryDelay);
  retryDelay = Math.min(retryDelay * 2, 10 * 60 * 1000);
}

/** Starts the background rhythm: on changes, every 5 minutes, when back online or back in view. */
export function start(handlers) {
  onDisconnect = (handlers && handlers.onDisconnect) || onDisconnect;
  store.subscribe(() => {
    const n = store.pendingCount();
    if (n > lastPending) syncSoon();
    if (n !== lastPending) setStatus({});
    lastPending = n;
  });
  window.addEventListener('online', () => syncNow());
  window.addEventListener('offline', () => setStatus({ state: 'offline', message: 'You’re offline. Changes are saved here and sync later.' }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const last = Date.parse(store.meta('lastSyncAt') || 0);
    if (!last || Date.now() - last > 60000) syncNow();
  });
  setInterval(() => {
    if (document.visibilityState === 'visible') syncNow();
  }, 5 * 60 * 1000);
  // While Claude is working on something you just asked for, look for the answer every 20 seconds.
  // While your desktop transcribes a recording, look every minute.
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if (claudeWaiting()) { syncNow(); return; }
    const last = Date.parse(store.meta('lastSyncAt') || 0);
    if (recordingsBusy() && (!last || Date.now() - last > 55000)) syncNow();
  }, 20000);
  lastPending = store.pendingCount();
}

/* ------------------------------------------------------ connect a device */

/** Trades a one-time code for this device's own key. Erases anything left on this device first. */
export async function connect(brainUrl, code) {
  const p = await ping(brainUrl);
  if (!p || p.app !== 'Skyway') throw new BrainError('bad_response', 'Something answered, but it isn’t the Skyway brain.');
  if (!p.ready) throw new BrainError('setup_needed', 'The brain can’t find its Sheet tabs. In the Sheet, run Skyway > Set up or repair the Sheet.');
  const res = await call(brainUrl, { action: 'pair', code });
  await store.wipe();
  await store.setMeta({
    brainUrl, deviceId: res.deviceId, key: res.key, deviceName: res.deviceName,
    brainId: res.brainId, since: 0, connectedAt: new Date().toISOString()
  });
  try {
    const hi = await authed(creds(), 'hello', {});
    await store.setMeta({ sheetUrl: hi.sheetUrl || '', brainVersion: hi.version || '' });
  } catch (err) {
    console.warn('hello failed', err);
  }
  return res;
}

export async function refreshHello() {
  try {
    const hi = await authed(creds(), 'hello', {});
    await store.setMeta({ sheetUrl: hi.sheetUrl || '', brainVersion: hi.version || '', deviceName: hi.deviceName || store.meta('deviceName') });
    return hi;
  } catch (err) {
    if (err.code === 'revoked' || err.code === 'unauthorized') handleError(err);
    throw err;
  }
}

export function devicesList() { return authed(creds(), 'devices.list', {}); }
export function revokeDevice(id) { return authed(creds(), 'devices.revoke', { targetId: id }); }
export function makeCode(name, kind) { return authed(creds(), 'devices.code', kind ? { name, kind } : { name }); }

/* ------------------------------------------------------ desktop collector */

/** A one-time code for the desktop collector. Its setup asks for this as "setup text": the brain address, #, the code. */
export async function collectorCode() {
  const r = await makeCode('Desktop collector', 'Collector');
  return Object.assign({ setupText: (r.brainUrl || store.meta('brainUrl')) + '#' + r.display }, r);
}

/* ------------------------------------------------------------ reminders */

export function remindersStatus() { return authed(creds(), 'reminders.status', {}); }
export function sendTestReminder() { return authed(creds(), 'reminders.test', {}); }

/* ------------------------------------------------------- step 6 */

/** A made-up meeting briefing, so you can see how they look. */
export function sendTestBriefing() { return authed(creds(), 'briefings.test', {}); }

/**
 * Asks the brain to look for past emails and meetings with someone: Gmail
 * right away (up to 20 seconds), and St. Thomas mail and calendars at the
 * desktop collector's next check. What it finds comes down with the next sync.
 */
export function historySearch(contactId) { return authed(creds(), 'history.search', { contactId }, 90000); }

/* ---------------------------------------------------------------- Gmail */

/** Whether the brain is reading Gmail, its last check, and the bulk mail it skipped this week. */
export function gmailStatus() { return authed(creds(), 'gmail.status', {}); }

/** Runs a Gmail check now. The very first one looks back 30 days, so it can take a minute or two. */
export function gmailCheck() { return authed(creds(), 'gmail.check', {}, 180000); }


/* ---------------------------------------------------------------- Claude */
// Step 8. Requests live on the brain's Claude tab, which only the brain
// writes. Each answer here is applied right away, so the screen doesn't
// wait for the next sync.

async function claudeCall(action, body, timeoutMs) {
  const r = await authed(creds(), action, body, timeoutMs);
  if (r.request) await store.applyServer({ Claude: [r.request] });
  return r;
}

/** body: { kind: 'Summarize', interactionId } or { kind: 'Brief me', contactId }, and again, note to ask again. */
export function claudeAsk(body) { return claudeCall('claude.ask', body, 60000); }
export function claudeCancel(id) { return claudeCall('claude.cancel', { id }); }
/** The request as text, for the Claude app. Gmail is read for it, so it can take a few seconds. */
export function claudePrompt(id) { return authed(creds(), 'claude.prompt', { id }, 90000); }
/** The answer you copied from the Claude app. */
export function claudePaste(id, text) { return claudeCall('claude.paste', { id, text }, 60000); }

/**
 * Tells the brain you reviewed a request (it clears its copy of the emails).
 * Offline, it's remembered here and sent after the next sync.
 */
export async function claudeFinish(id, added) {
  try {
    return await claudeCall('claude.finish', { id, added });
  } catch (err) {
    if (err.code !== 'offline' && err.code !== 'busy') throw err;
    const later = Object.assign({}, store.meta('claudeDone') || {});
    later[id] = { added, at: new Date().toISOString() };
    await store.setMeta({ claudeDone: later });
    return null;
  }
}

async function flushClaudeFinishes() {
  const waiting = store.meta('claudeDone') || {};
  const ids = Object.keys(waiting);
  if (!ids.length) return;
  const left = Object.assign({}, waiting);
  for (const id of ids) {
    try {
      await claudeCall('claude.finish', { id, added: waiting[id].added });
      delete left[id];
    } catch (err) {
      if (err.code === 'offline' || err.code === 'busy') break;
      delete left[id];
    }
  }
  await store.setMeta({ claudeDone: Object.keys(left).length ? left : undefined });
}

/** A request asked for in the last 10 minutes that hasn't come back yet. */
function claudeWaiting() {
  const since = Date.now() - 10 * 60000;
  for (const r of store.table('Claude').values()) {
    if ((r.status === 'Waiting' || r.status === 'Working') && Date.parse(r.requestedAt || '') > since) return true;
  }
  return false;
}

/* ------------------------------------------------------------ recordings */
// Step 9. Recordings live on the brain's Recordings tab, which only the
// brain writes. Each answer here is applied right away.

async function recCall(action, body, timeoutMs) {
  const r = await authed(creds(), action, body, timeoutMs);
  const changes = {};
  if (r.recording) changes.Recordings = [r.recording];
  if (r.request) changes.Claude = [r.request];
  if (Object.keys(changes).length) await store.applyServer(changes);
  return r;
}

const transcripts = new Map();

/** A recording's transcript: [[seconds, "Speaker 1", text]]. Kept in memory while the app is open. */
export async function recTranscript(id, fresh) {
  if (!fresh && transcripts.has(id)) return transcripts.get(id);
  const r = await authed(creds(), 'recordings.transcript', { id }, 90000);
  const lines = Array.isArray(r.lines) ? r.lines : [];
  transcripts.set(id, lines);
  return lines;
}

/** The transcript if it's here already, or null. */
export function recTranscriptHere(id) { return transcripts.get(id) || null; }

/** body: { id, eventId, contactIds, labels, summarize }. Brings back the history entries it made. */
export async function recSave(body) {
  const r = await recCall('recordings.save', body, 90000);
  syncNow();
  return r;
}
export function recLabels(id, labels) { return recCall('recordings.labels', { id, labels }, 60000); }
/** Discards a recording from the review queue, or deletes a saved one's transcript. */
export async function recDiscard(id) {
  transcripts.delete(id);
  const r = await recCall('recordings.discard', { id }, 60000);
  syncNow();   // a saved one's history entries change too
  return r;
}
export function recRetry(id) { return recCall('recordings.retry', { id }, 60000); }

function recordingsBusy() {
  for (const r of store.table('Recordings').values()) {
    if (!r.deleted && (r.status === 'Waiting' || r.status === 'Transcribing')) return true;
  }
  return false;
}

/** True if the brain is at least this version, like '1.2.0'. False if it hasn't said yet. */
export function brainAtLeast(want) {
  const have = String(store.meta('brainVersion') || '').split('.').map(Number);
  const need = String(want).split('.').map(Number);
  if (!have.length || isNaN(have[0])) return false;
  for (let i = 0; i < need.length; i++) {
    const a = have[i] || 0, b = need[i] || 0;
    if (a !== b) return a > b;
  }
  return true;
}
