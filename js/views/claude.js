// Skyway app · Claude (step 8): Summarize an email, Brief me on a person,
// summarize a recorded conversation (step 9), review what Claude suggests,
// the Claude app when your desktop is off, and the Claude settings. Claude runs on your desktop under your Claude plan,
// only when you tap one of these buttons; nothing is added until you choose.

import * as store from '../store.js';
import * as sync from '../sync.js';
import * as model from '../model.js';
import * as actions from '../actions.js';
import { ui, toast, ask } from '../main.js';
import { h, fmtDate, fmtDay, fmtTime, plural, firstName, ymdOf, todayYmd, safeUrl, sourceLabel, andList, parseYmd } from '../util.js';
import { icon } from '../icons.js';
import { avatar, sheetHead, subHead, topHead, empty, chip } from './parts.js';
import { recordingsRows, recordingsState, recordingsSettingActs } from './recordings.js';

const CLAUDE_APP = 'https://claude.ai/new';

/** Claude buttons show once the brain has step 8 and you turned them on. */
export function claudeAvailable() {
  return sync.brainAtLeast('1.6.0') && model.claudeOn();
}

function when(iso) {
  if (!iso) return '';
  return ymdOf(new Date(iso)) === todayYmd() ? fmtTime(iso) : fmtDay(iso) + ', ' + fmtTime(iso);
}

function personOf(r) { return r ? model.getLive('Contacts', r.contactId) : null; }
function emailOf(r) { return r && r.interactionId ? model.getLive('Interactions', r.interactionId) : null; }
function recordingOf(r) { return r && r.kind === 'Transcript' ? model.recordingFor(r.interactionId) : null; }
function backTo(r) {
  const rec = recordingOf(r);
  if (rec) return '#/transcript/' + rec.id;
  return r && r.contactId ? '#/people/' + r.contactId : '#/review';
}

/** "Recorded conversation · Wed, Dec 2 · 47 min" */
function recordingLine(r) {
  const rec = recordingOf(r);
  if (!rec) return 'Recorded conversation';
  const m = Math.round((Number(rec.durationSec) || 0) / 60);
  return ['Recorded conversation', fmtDay(rec.recordedAt), m ? m + ' min' : ''].filter(Boolean).join(' · ');
}

/** What a request is about, in a few words: the email's subject, the meeting, or Briefing. */
function aboutWords(r, i) {
  if (r.kind === 'Brief me') return 'Briefing';
  if (r.kind === 'Transcript') {
    const rec = recordingOf(r);
    return rec ? model.recTitle(rec) : (i && i.subject) || 'A recorded conversation';
  }
  return (i && i.subject) || 'An email';
}

/** "Your email to Jon Schmidt · Nov 30 · Gmail" */
function emailLine(i, c) {
  if (!i) return '';
  const who = (c && c.name) || 'them';
  const what = i.direction === 'Outbound' ? 'Your email to ' + who : (i.direction === 'Inbound' ? 'Email from ' + who : 'Email with ' + who);
  return [what, fmtDate(i.occurredAt), sourceLabel(i.source)].filter(Boolean).join(' · ');
}

/* ------------------------------------------------------------- asking */

/**
 * Asks Claude. The request goes to the brain, and your desktop picks it up
 * within a minute. If your desktop looks offline, the Claude app screen
 * opens instead (unless you turned that off in Settings).
 */
export async function askClaude(body) {
  if (store.pendingCount()) await sync.syncNow();
  let r;
  try {
    r = await sync.claudeAsk(body);
  } catch (err) {
    if (err.code === 'offline') throw new Error('You’re offline. Ask again when you’re connected.');
    if (err.code === 'unknown_action') throw new Error('The brain doesn’t have step 8 yet. Update it (step 8 of the setup guide).');
    if (body.kind === 'Transcript' && err.code === 'bad_request' && /kind must be/.test(err.message)) {
      throw new Error('The brain doesn’t have step 9 yet. Update it (step 9 of the setup guide).');
    }
    throw err;
  }
  const req = r.request;
  const d = model.claudeDesktop();
  if (!d.online && model.settingBool('claudeOffer')) {
    ui.go('#/claude/' + req.id + '/copy');
  } else {
    toast(d.online ? 'Asked. Your desktop usually answers within a minute or two.' : 'Asked. It runs when your desktop is on.', { ms: 4500 });
  }
  return req;
}

/* --------------------------------------------- on someone's page */

function waitWords(r) {
  const d = model.claudeDesktop();
  const asked = 'asked ' + when(r.requestedAt);
  if (model.claudeStatusOf(r) === 'Working') return { text: 'Claude is working on it · ' + asked, off: false };
  if (!d.everSeen) return { text: 'Waiting for your desktop, which isn’t set up for Claude yet · ' + asked, off: true };
  if (!d.online) return { text: 'Your desktop is offline · ' + asked, off: true };
  if (d.problem && !d.ready) return { text: d.problem, off: true };
  return { text: 'Waiting for your desktop · ' + asked, off: false };
}

function waitRow(r) {
  const w = waitWords(r);
  return h`<div class="claude-wait">
    <span class="dot ${w.off ? 'off' : ''}" aria-hidden="true"></span>
    <span class="grow">${w.text}</span>
    ${w.off && model.settingBool('claudeOffer') ? h`<a class="ext" href="#/claude/${r.id}/copy">Use the Claude app</a>` : ''}
    <button type="button" class="ext" data-act="claude-cancel" data-id="${r.id}">Cancel</button>
  </div>`;
}

function readyBlock(r) {
  return h`<div class="claude-ready">
    <span class="main"><b>${r.kind === 'Brief me' ? 'Claude’s briefing is ready' : 'Claude’s suggestions are ready'}</b>
      <small>${model.claudeWhat(r)}</small></span>
    <a class="btn small" href="#/claude/${r.id}">Review</a>
  </div>`;
}

function failBlock(r) {
  return h`<div class="claude-fail">
    <span class="grow"><b>Claude couldn’t do this one.</b> ${r.error || ''}</span>
    <button type="button" class="ext" data-act="claude-again" data-id="${r.id}">Ask again</button>
  </div>`;
}

const aiEdit = { id: '', text: '' };

/** Claude's summary you kept for an email, with Edit and Remove. */
function savedSummary(i) {
  const text = String(i.aiSummary || '').trim();
  if (!text) return '';
  if (aiEdit.id === i.id) {
    return h`<form class="claude-saved editing" data-form="ai-summary" data-id="${i.id}">
      <label class="label" for="ai-${i.id}">Summary by Claude</label>
      <textarea id="ai-${i.id}" name="ai" rows="4" data-skip>${aiEdit.text}</textarea>
      <div class="row-actions"><button class="btn small" type="submit">Save</button>
        <button type="button" class="btn small ghost" data-act="claude-ai-cancel">Cancel</button></div>
    </form>`;
  }
  const r = model.claudeForEmail(i.id);
  const saved = r && model.claudeStatusOf(r) === 'Done' ? fmtDate(r.updatedAt || r.finishedAt) : '';
  return h`<div class="claude-saved">
    <span class="label">${icon('brief', 14)}Summary by Claude${saved ? ' · saved ' + saved : ''}</span>
    <p>${text}</p>
    <span class="claude-saved-actions">
      <button type="button" class="ext" data-act="claude-ai-edit" data-id="${i.id}">Edit</button>
      <button type="button" class="ext" data-act="claude-ai-remove" data-id="${i.id}">Remove</button>
    </span>
  </div>`;
}

/** Under an email (or a recorded conversation) in someone's history: Claude's summary, or where a request stands. */
export function emailClaudeBlock(i) {
  const saved = savedSummary(i);
  const recorded = sync.brainAtLeast('1.7.0') && !!model.recordingFor(i.id);
  if (!sync.brainAtLeast('1.6.0') || !(model.canSummarize(i) || recorded)) return saved;
  const r = model.claudeForEmail(i.id);
  const st = model.claudeStatusOf(r);
  let state = '';
  if (r && (st === 'Waiting' || st === 'Working')) state = waitRow(r);
  else if (r && st === 'Ready') state = readyBlock(r);
  else if (r && st === 'Failed' && model.claudeOn()) state = failBlock(r);
  return h`${saved}${state}`;
}

/** "Summarize with Claude", in an email's row of links, when nothing is under way for it. */
export function emailClaudeLink(i) {
  const recorded = sync.brainAtLeast('1.7.0') && !!model.recordingFor(i.id);
  if (!claudeAvailable() || !(model.canSummarize(i) || recorded) || String(i.aiSummary || '').trim()) return '';
  const r = model.claudeForEmail(i.id);
  if (r && ['Waiting', 'Working', 'Ready', 'Failed'].includes(model.claudeStatusOf(r))) return '';
  return h`<button type="button" class="ext" data-act="${recorded ? 'claude-transcript' : 'claude-summarize'}" data-id="${i.id}">Summarize with Claude</button>`;
}

/**
 * On a transcript (step 9): Claude's summary you kept, where a request
 * stands, or the button to ask. interactionId is the recording's main
 * history entry.
 */
export function transcriptClaudeBlock(interactionId) {
  const i = model.getLive('Interactions', interactionId);
  if (!i) return '';
  const saved = savedSummary(i);
  const r = model.claudeForEmail(i.id);
  const st = model.claudeStatusOf(r);
  if (r && (st === 'Waiting' || st === 'Working')) return h`${saved}${waitRow(r)}`;
  if (r && st === 'Ready') return h`${saved}${readyBlock(r)}`;
  if (r && st === 'Failed' && model.claudeOn()) return h`${saved}${failBlock(r)}`;
  if (saved || !claudeAvailable() || !sync.brainAtLeast('1.7.0')) return saved;
  return h`<button type="button" class="btn secondary block" data-act="claude-transcript" data-id="${i.id}">${icon('sparkle', 18)}Summarize with Claude</button>`;
}

/** Brief me, under the buttons on someone's page, and where the latest briefing stands. */
export function briefSection(c) {
  if (!sync.brainAtLeast('1.6.0')) return '';
  const r = model.claudeBriefing(c.id);
  const st = model.claudeStatusOf(r);
  const open = r && ['Waiting', 'Working', 'Ready'].includes(st);
  if (!model.claudeOn() && !open) return '';
  let state = '';
  if (r && (st === 'Waiting' || st === 'Working')) state = waitRow(r);
  else if (r && st === 'Ready') state = readyBlock(r);
  else if (r && st === 'Failed') state = failBlock(r);
  else if (r && (st === 'Done' || st === 'Skipped')) {
    state = h`<p class="claude-last"><a href="#/claude/${r.id}">${icon('brief', 14)}Claude’s briefing from ${fmtDate(r.finishedAt || r.requestedAt)}</a></p>`;
  }
  return h`<div class="brief-me">
    ${open || !model.claudeOn() ? '' : h`<button type="button" class="btn secondary block" data-act="claude-brief" data-id="${c.id}">${icon('brief', 18)}Brief me with Claude</button>`}
    ${state}
  </div>`;
}

/** The buttons above, for every screen that shows them. */
export const claudeActs = {
  async 'claude-summarize'(el) {
    el.disabled = true;
    try {
      await askClaude({ kind: 'Summarize', interactionId: el.dataset.id });
    } finally {
      el.disabled = false;
    }
  },
  async 'claude-transcript'(el) {
    el.disabled = true;
    try {
      await askClaude({ kind: 'Transcript', interactionId: el.dataset.id });
    } finally {
      el.disabled = false;
    }
  },
  async 'claude-brief'(el) {
    el.disabled = true;
    try {
      await askClaude({ kind: 'Brief me', contactId: el.dataset.id });
    } finally {
      el.disabled = false;
    }
  },
  async 'claude-again'(el) {
    const r = model.getLive('Claude', el.dataset.id);
    if (!r) return;
    await askClaude(r.kind === 'Brief me' ? { kind: 'Brief me', contactId: r.contactId, again: r.id } :
      { kind: r.kind === 'Transcript' ? 'Transcript' : 'Summarize', interactionId: r.interactionId, again: r.id });
  },
  async 'claude-cancel'(el) {
    try {
      await sync.claudeCancel(el.dataset.id);
      toast('Cancelled. Nothing went to Claude.');
    } catch (err) {
      if (err.code === 'offline') throw new Error('You’re offline, so it couldn’t be cancelled. Try again when you’re connected.');
      throw err;
    }
  },
  'claude-ai-edit'(el) {
    const i = model.getLive('Interactions', el.dataset.id);
    if (!i) return;
    aiEdit.id = i.id;
    aiEdit.text = i.aiSummary || '';
    ui.render();
    const box = document.getElementById('ai-' + i.id);
    if (box) box.focus();
  },
  'claude-ai-cancel'() {
    aiEdit.id = '';
    ui.render();
  },
  async 'claude-ai-remove'(el) {
    const i = model.getLive('Interactions', el.dataset.id);
    if (!i) return;
    const ok = await ask({ title: 'Remove Claude’s summary?', body: i.type === 'Email' ? 'The email stays in their history with its first lines.' : 'The conversation stays in their history.', ok: 'Remove' });
    if (!ok) return;
    const before = i.aiSummary;
    await store.save('Interactions', { id: i.id, aiSummary: '' });
    toast('Removed.', { action: { label: 'Undo', fn: () => store.save('Interactions', { id: i.id, aiSummary: before }) } });
  }
};

/** Keeps what you type in the summary editor, so a sync while you type doesn't lose it. */
export function claudeInput(el) {
  if (el && el.name === 'ai') aiEdit.text = el.value;
}

/** Saves an edited summary (the form in savedSummary). Returns true if it handled the form. */
export async function claudeSubmit(form) {
  if (form.dataset.form !== 'ai-summary') return false;
  const text = String(form.ai.value || '').trim();
  aiEdit.id = '';
  await store.save('Interactions', { id: form.dataset.id, aiSummary: text });
  toast(text ? 'Saved.' : 'Removed.');
  return true;
}

/* ----------------------------------------------------- review queue */

/** One answer waiting for review, for the "From Claude" section of the review queue. */
export function reviewCard(r) {
  const c = personOf(r);
  const i = emailOf(r);
  const rec = recordingOf(r);
  const what = aboutWords(r, i) + (rec ? ', ' + fmtDate(rec.recordedAt) + ' · from your recording' : '');
  return h`<article class="card qcard">
    <div class="qhead">${avatar(c)}
      <a class="main" href="#/people/${c.id}"><b>${c.name}</b><small>${what}</small></a>
      <a class="btn small" href="#/claude/${r.id}">Review</a></div>
    <p class="muted small">${model.claudeWhat(r)} · ${when(r.finishedAt || r.updatedAt)}</p>
  </article>`;
}

/* ------------------------------------------------- the thread, as text */

/** The emails Claude read, from the brain's copy: [{ from, date, to, subject, body }] or [{ note }]. */
function threadParts(text) {
  return String(text || '').split('\n-----\n').map((part) => {
    const t = part.trim();
    if (/^\(\d+ earlier emails? left out\.\)$/.test(t)) return { note: t.slice(1, -1) };
    const cut = part.indexOf('\n\n');
    const head = cut >= 0 ? part.slice(0, cut) : part;
    const hd = {};
    head.split('\n').forEach((line) => {
      const m = /^(From|To|Cc|Date|Subject): (.*)$/.exec(line);
      if (m) hd[m[1].toLowerCase()] = m[2];
    });
    return { from: hd.from || '', to: hd.to || '', date: hd.date || '', subject: hd.subject || '', body: cut >= 0 ? part.slice(cut + 2) : '' };
  }).filter((p) => p.note || p.from || p.body);
}

function nameOf(addr) {
  const m = /^(.*?)\s*<[^>]*>$/.exec(String(addr || ''));
  return (m ? m[1] : addr) || 'Someone';
}

function threadHtml(parts) {
  return h`<div class="thread">${parts.map((p) => p.note ? h`<p class="muted small">${p.note}.</p>` :
    h`<article class="thread-msg">
      <p class="thread-from"><b>${nameOf(p.from)}</b><small>${p.date}</small></p>
      <p class="thread-body">${p.body}</p>
    </article>`)}</div>`;
}

function emailCount(parts) { return parts.filter((p) => !p.note).length; }

/* --------------------------------------------- Claude's suggestions */

const draft = { id: '', summaryOn: false, summary: '', editing: false, tasks: [], dates: [], thread: false, busy: false, again: false, note: '' };

/**
 * In a recorded group conversation Claude names whoever owes a task: the
 * person of that name who was there, or the request's own person.
 */
function taskPerson(r, who) {
  const rec = recordingOf(r);
  const w = String(who || '').trim().toLowerCase();
  if (!rec || !w) return r.contactId;
  const people = model.recPeople(rec);
  const hit = people.find((c) => String(c.name || '').toLowerCase() === w) ||
    people.find((c) => (firstName(c.name) || '').toLowerCase() === w) ||
    people.find((c) => String(c.name || '').toLowerCase().split(/\s+/).includes(w));
  return hit ? hit.id : r.contactId;
}

function loadDraft(r) {
  if (draft.id === r.id) return;
  const s = model.claudeSuggestions(r);
  Object.assign(draft, {
    id: r.id,
    summaryOn: r.kind !== 'Brief me' && !!String(r.summary || '').trim(),
    summary: String(r.summary || ''),
    editing: false,
    tasks: s.tasks.filter((t) => typeof t === 'object' && t.title).map((t) => ({
      on: true, title: String(t.title), owner: t.owner === 'Them' ? 'Them' : 'Me', due: parseYmd(t.due) ? t.due : '', why: String(t.why || ''),
      contactId: t.owner === 'Them' ? taskPerson(r, t.who) : r.contactId
    })),
    dates: s.dates.filter((d) => typeof d === 'object' && d.name && parseYmd(d.date)).map((d) => ({
      on: true, name: String(d.name), date: d.date, time: /^\d{1,2}:\d{2}$/.test(String(d.time || '')) ? d.time : '', why: String(d.why || '')
    })),
    thread: false, busy: false, again: false, note: ''
  });
}

function chosenCount() {
  return (draft.summaryOn && draft.summary.trim() ? 1 : 0) + draft.tasks.filter((t) => t.on).length + draft.dates.filter((d) => d.on).length;
}

function ownerWords(t, c) {
  const p = t.contactId ? model.getLive('Contacts', t.contactId) : null;
  return t.owner === 'Them' ? (firstName((p || c) && (p || c).name) || 'They') + ' owes' : 'You owe';
}

function dateWords(d) {
  const p = parseYmd(d.date);
  if (!p) return '';
  if (!d.time) return fmtDay(d.date) + ' · time not set';
  const [hh, mm] = d.time.split(':').map(Number);
  return fmtDay(d.date) + ' · ' + fmtTime(new Date(p.y, p.m - 1, p.d, hh, mm));
}

function sourceCard(r, c, i, parts, desktop) {
  if (r.kind === 'Brief me') {
    return h`<section class="claude-source">
      <p class="meta">${c.name} · from everything Skyway has logged</p>
      <b>Briefing</b>
    </section>`;
  }
  if (r.kind === 'Transcript') {
    const rec = recordingOf(r);
    return h`<section class="claude-source">
      <p class="meta">${recordingLine(r)}</p>
      <b>${aboutWords(r, i)}</b>
      ${rec ? h`<a class="ext" href="#/transcript/${rec.id}">Read the transcript</a>` : ''}
    </section>`;
  }
  const n = emailCount(parts);
  return h`<section class="claude-source">
    <p class="meta">${emailLine(i, c)}</p>
    <b>${(i && i.subject) || '(No subject)'}</b>
    ${!desktop && n ? h`<button type="button" class="ext" data-act="thread" aria-expanded="${draft.thread}">${draft.thread ? 'Hide the thread' : 'Read the thread (' + plural(n, 'email') + ')'}</button>` : ''}
    ${!desktop && draft.thread ? threadHtml(parts) : ''}
  </section>`;
}

function summarySection(r, c) {
  if (!String(r.summary || '').trim()) return '';
  if (r.kind === 'Brief me') {
    const pts = model.claudeSuggestions(r).points;
    return h`<section class="sug-sec">
      <h2>Briefing</h2>
      <p class="sug-text">${r.summary}</p>
      ${pts.length ? h`<h3>Worth mentioning</h3><ul class="sug-points">${pts.map((p) => h`<li>${p}</li>`)}</ul>` : ''}
    </section>`;
  }
  return h`<section class="sug-sec">
    <h2>Summary</h2>
    <div class="sug-item">
      <input type="checkbox" id="sug-sum" data-sug="summary" ${draft.summaryOn ? 'checked' : ''}>
      <div class="sug-main">
        <label for="sug-sum"><b>${r.kind === 'Transcript' ? 'Save to the meeting in their history' : 'Save to this email’s history'}</b></label>
        ${draft.editing ? h`<textarea name="summary" rows="5" data-sumtext aria-label="Summary">${draft.summary}</textarea>`
    : h`<p class="sug-text">${draft.summary}</p>`}
        <button type="button" class="ext" data-act="edit-summary">${draft.editing ? 'Done editing' : 'Edit summary'}</button>
      </div>
    </div>
  </section>`;
}

function tasksSection(c) {
  if (!draft.tasks.length) return '';
  return h`<section class="sug-sec">
    <h2>Tasks <span class="count">${draft.tasks.length}</span></h2>
    <ul class="sug-list">${draft.tasks.map((t, n) => h`<li class="sug-item">
      <input type="checkbox" id="sug-t${n}" data-sug="task:${n}" ${t.on ? 'checked' : ''}>
      <div class="sug-main">
        <label for="sug-t${n}"><b>${t.title}</b></label>
        <span class="sug-meta">
          <button type="button" class="owner-chip ${t.owner === 'Them' ? 'them' : ''}" data-act="owner" data-n="${n}"
            title="Tap to switch who owes it">${ownerWords(t, c)}</button>
          <label class="due-pill">Due <input type="date" value="${t.due}" data-due="${n}" aria-label="Due date for ${t.title}"></label>
        </span>
        ${t.why ? h`<p class="why">${t.why}</p>` : ''}
      </div>
    </li>`)}</ul>
  </section>`;
}

function datesSection(c) {
  if (!draft.dates.length) return '';
  const first = firstName(c && c.name) || 'They';
  return h`<section class="sug-sec">
    <h2>Dates <span class="count">${draft.dates.length}</span></h2>
    <ul class="sug-list">${draft.dates.map((d, n) => h`<li class="sug-item">
      <input type="checkbox" id="sug-d${n}" data-sug="date:${n}" ${d.on ? 'checked' : ''}>
      <div class="sug-main">
        <label for="sug-d${n}"><b>Add to Events: ${d.name}</b></label>
        <p class="sug-when">${dateWords(d)}</p>
        <p class="why">${first} will be on the event.${d.time ? '' : ' Without a time it’s an all-day event; set the time later in Events.'}${d.why ? ' ' + d.why : ''}</p>
      </div>
    </li>`)}</ul>
  </section>`;
}

function madeBy(r) {
  const where = r.runner === 'Claude app' ? 'in the Claude app' : 'on your desktop';
  return h`<p class="fineprint">Made by Claude ${where}${r.finishedAt ? ' · ' + fmtDate(r.finishedAt) + ', ' + fmtTime(r.finishedAt) : ''}<br>
    Counts toward your Claude plan’s usage</p>`;
}

function againForm() {
  return h`<form class="claude-again" data-form="ask-again">
    <label class="field"><span>Anything Claude should do differently? (optional)</span>
      <textarea name="note" rows="3" maxlength="500" data-skip placeholder="Focus on the dates, say">${draft.note}</textarea></label>
    <div class="row-actions"><button class="btn small" type="submit">Ask again</button>
      <button type="button" class="btn small ghost" data-act="again-cancel">Cancel</button></div>
  </form>`;
}

function readyFoot(r) {
  const n = chosenCount();
  return h`<footer class="sheet-foot claude-foot">
    ${draft.again ? againForm() : ''}
    <button type="button" class="btn block big" data-act="add" ${n && !draft.busy ? '' : 'disabled'}>${n ? 'Add ' + n + ' selected' : 'Check what to add'}</button>
    <div class="row-actions center">
      <button type="button" class="btn small ghost" data-act="skip" ${draft.busy ? 'disabled' : ''}>Skip all</button>
      <button type="button" class="btn small ghost" data-act="again-open" aria-expanded="${draft.again}">Ask again</button>
    </div>
  </footer>`;
}

/** What the screen says for a request that isn't ready: still waiting, failed, cancelled, or already reviewed. */
function notReady(r, c) {
  const st = model.claudeStatusOf(r);
  const first = firstName(c.name) || c.name;
  if (st === 'Waiting' || st === 'Working') {
    const w = waitWords(r);
    return h`<div class="searching card"><span class="spinner" aria-hidden="true"></span>
      <div><b>${st === 'Working' ? 'Claude is working on it…' : 'Claude hasn’t answered yet'}</b>
        <p class="muted small">${/[.!?]$/.test(w.text) ? w.text : w.text + '.'} This screen updates by itself.</p>
        <p class="row-actions">${w.off && model.settingBool('claudeOffer') ? h`<a class="btn small" href="#/claude/${r.id}/copy">Use the Claude app</a>` : ''}
          <button type="button" class="btn small ghost" data-act="claude-cancel" data-id="${r.id}">Cancel</button></p></div></div>`;
  }
  if (st === 'Failed') {
    return h`<div class="note warn"><span>${icon('alert', 18)}</span><div>
      <p><b>Claude couldn’t do this one.</b> ${r.error || ''}</p>
      <p class="note-actions"><button class="btn small" data-act="claude-again" data-id="${r.id}">Ask again</button>
        ${model.settingBool('claudeOffer') ? h`<a class="btn small secondary" href="#/claude/${r.id}/copy">Use the Claude app</a>` : ''}</p></div></div>`;
  }
  if (st === 'Cancelled') {
    return empty('You cancelled this request', 'Nothing went to Claude. You can ask again from ' + first + '’s page.',
      h`<a class="btn secondary" href="#/people/${c.id}">Open ${first}’s page</a>`);
  }
  return '';
}

/** A request you already reviewed: what Claude said, and what you did with it. */
function reviewed(r, c) {
  const st = model.claudeStatusOf(r);
  const s = model.claudeSuggestions(r);
  const did = st === 'Skipped' ? 'You skipped these suggestions.' : 'You added ' + (r.added || 'what you chose') + '.';
  return h`<div class="stack">
    <div class="note"><span>${icon('checkCircle', 18)}</span><span>${did}</span></div>
    ${r.summary ? h`<section class="sug-sec"><h2>${r.kind === 'Brief me' ? 'Briefing' : 'Summary'}</h2><p class="sug-text">${r.summary}</p>
      ${s.points.length ? h`<ul class="sug-points">${s.points.map((p) => h`<li>${p}</li>`)}</ul>` : ''}</section>` : ''}
    ${s.tasks.length ? h`<section class="sug-sec"><h2>Tasks Claude suggested</h2><ul class="sug-points">${s.tasks.map((t) => h`<li>${t.title}${t.due ? ' (due ' + fmtDate(t.due) + ')' : ''}</li>`)}</ul></section>` : ''}
    ${s.dates.length ? h`<section class="sug-sec"><h2>Dates Claude suggested</h2><ul class="sug-points">${s.dates.map((d) => h`<li>${d.name}, ${fmtDay(d.date)}</li>`)}</ul></section>` : ''}
    ${madeBy(r)}
    ${model.claudeOn() ? h`<p><button class="btn small secondary" data-act="claude-again" data-id="${r.id}">Ask again</button></p>` : ''}
  </div>`;
}

function readyBody(r, c, i, parts, desktop) {
  return h`
    ${desktop ? '' : sourceCard(r, c, i, parts, false)}
    <p class="muted">${r.kind === 'Brief me' ? 'Check the tasks and dates. Uncheck anything you don’t want, then add the rest.'
    : 'Check the names and dates. Uncheck anything you don’t want, then add the rest.'}</p>
    ${summarySection(r, c)}
    ${tasksSection(c)}
    ${datesSection(c)}
    ${!draft.tasks.length && !draft.dates.length && !String(r.summary || '').trim() ? h`<p class="muted">Claude didn’t find anything to add.</p>` : ''}
    ${madeBy(r)}`;
}

export const claudeView = {
  id: 'claude', navKey: 'people', live: true,
  get chrome() { return ui.desktop() ? 'tabs' : 'sheet'; },
  title(route) {
    const r = model.getLive('Claude', route.parts[1]);
    return r && r.kind === 'Brief me' ? 'Claude’s briefing' : 'Claude’s suggestions';
  },
  render(route) {
    const r = model.getLive('Claude', route.parts[1]);
    const c = personOf(r);
    const desktop = ui.desktop();
    const title = r && r.kind === 'Brief me' ? 'Claude’s briefing' : 'Claude’s suggestions';
    if (!r || !c) {
      return h`<div class="page">${subHead({ title, back: '#/review' })}
        ${empty('This request isn’t here anymore', 'The person it was about may have been merged or removed.')}</div>`;
    }
    const st = model.claudeStatusOf(r);
    const i = emailOf(r);
    const parts = threadParts(r.sourceText);
    if (st === 'Ready') loadDraft(r);
    const body = st === 'Ready' ? readyBody(r, c, i, parts, desktop) : (st === 'Done' || st === 'Skipped' ? reviewed(r, c) : notReady(r, c));
    if (desktop) {
      const n = emailCount(parts);
      const head = r.kind === 'Brief me' ? 'Briefing on ' + c.name : (r.kind === 'Transcript' ? aboutWords(r, i) : (i && i.subject) || 'An email with ' + c.name);
      const meta = r.kind === 'Brief me' ? 'From everything Skyway has logged with ' + (firstName(c.name) || c.name)
        : (r.kind === 'Transcript' ? recordingLine(r) : [n ? plural(n, 'email') : '', emailLine(i, c)].filter(Boolean).join(' · '));
      return h`<div class="page wide claude-desk">
        <p class="crumbs"><a href="#/people">People</a> › <a href="#/people/${c.id}">${c.name}</a></p>
        ${topHead({ title: head })}
        <p class="muted">${meta}</p>
        <div class="${st === 'Ready' && n ? 'claude-grid' : ''}">
          ${st === 'Ready' && n ? h`<section class="card thread-card">
            <div class="card-head"><h2>The thread</h2></div>
            <p class="muted small">${i && i.source === 'Outlook' ? 'Full text read from classic Outlook on your desktop when you asked' : 'Full text read from Gmail when you asked'}</p>
            ${threadHtml(parts)}
            ${i && safeUrl(i.link) ? h`<a class="ext" href="${safeUrl(i.link)}" target="_blank" rel="noopener">Open in ${sourceLabel(i.source)}${icon('external', 14)}</a>` : ''}
          </section>` : ''}
          <section class="card sug-card">
            <div class="card-head"><h2>${title}</h2></div>
            <div class="stack">${body}</div>
            ${st === 'Ready' ? readyFoot(r) : ''}
          </section>
        </div>
      </div>`;
    }
    return h`<div class="sheet claude-sheet">
      ${sheetHead({ title, close: backTo(r) })}
      <div class="sheet-body stack">${body}</div>
      ${st === 'Ready' ? readyFoot(r) : ''}
    </div>`;
  },
  change(el) {
    const s = el.dataset.sug;
    if (s) {
      const [kind, n] = s.split(':');
      if (kind === 'summary') draft.summaryOn = el.checked;
      if (kind === 'task' && draft.tasks[n]) draft.tasks[n].on = el.checked;
      if (kind === 'date' && draft.dates[n]) draft.dates[n].on = el.checked;
      ui.render();
      return;
    }
    if (el.dataset.due !== undefined && draft.tasks[el.dataset.due]) draft.tasks[el.dataset.due].due = el.value;
  },
  input(el) {
    if (el.dataset.sumtext !== undefined) draft.summary = el.value;
    if (el.name === 'note') draft.note = el.value;
  },
  async submit(form, ev, route) {
    if (form.dataset.form !== 'ask-again') return;
    const r = model.getLive('Claude', route.parts[1]);
    if (!r) return;
    const note = String(form.note.value || '').trim();
    draft.again = false;
    const body = r.kind === 'Brief me' ? { kind: 'Brief me', contactId: r.contactId } :
      { kind: r.kind === 'Transcript' ? 'Transcript' : 'Summarize', interactionId: r.interactionId };
    await askClaude(Object.assign(body, { again: r.id, note }));
    if (/^#\/claude\//.test(location.hash) && !/\/copy$/.test(location.hash)) ui.back(backTo(r));
  },
  act: Object.assign({}, claudeActs, {
    thread() {
      draft.thread = !draft.thread;
      ui.render();
    },
    'edit-summary'() {
      draft.editing = !draft.editing;
      ui.render();
      if (draft.editing) {
        const box = document.querySelector('[data-sumtext]');
        if (box) box.focus();
      }
    },
    owner(el) {
      const t = draft.tasks[el.dataset.n];
      if (!t) return;
      t.owner = t.owner === 'Them' ? 'Me' : 'Them';
      ui.render();
    },
    'again-open'() {
      draft.again = !draft.again;
      ui.render();
    },
    'again-cancel'() {
      draft.again = false;
      ui.render();
    },
    async add(el, ev, route) {
      const r = model.getLive('Claude', route.parts[1]);
      if (!r || draft.busy) return;
      const choice = {
        summary: draft.summaryOn ? draft.summary : '',
        tasks: draft.tasks.filter((t) => t.on),
        dates: draft.dates.filter((d) => d.on)
      };
      const { items, added } = actions.claudeItems(r, choice);
      if (!items.length) return;
      draft.busy = true;
      try {
        await store.saveMany(items);
        await sync.claudeFinish(r.id, added);
      } finally {
        draft.busy = false;
      }
      const words = [added.summary ? 'the summary' : '', added.tasks ? plural(added.tasks, 'task') : '', added.dates ? plural(added.dates, 'event') : ''].filter(Boolean);
      toast('Added ' + andList(words) + '.');
      draft.id = '';
      ui.back(backTo(r));
    },
    async skip(el, ev, route) {
      const r = model.getLive('Claude', route.parts[1]);
      if (!r) return;
      const ok = await ask({ title: 'Skip Claude’s suggestions?', body: 'Nothing is added. You can ask Claude again later.', ok: 'Skip all' });
      if (!ok) return;
      await sync.claudeFinish(r.id, {});
      toast('Skipped.');
      draft.id = '';
      ui.back(backTo(r));
    }
  })
};

/* ------------------------------------- the Claude app, from this phone */

const copy = { id: '', prompt: '', partial: false, loading: false, error: '', answer: '', busy: false, copied: false };

function loadPrompt(id) {
  if (copy.loading) return;
  copy.loading = true;
  copy.error = '';
  sync.claudePrompt(id).then((r) => {
    if (copy.id !== id) return;
    copy.prompt = r.prompt || '';
    copy.partial = !!r.partial;
  }).catch((err) => {
    if (copy.id !== id) return;
    copy.error = err.code === 'offline' ? 'You’re offline. Connect to get the request.' : err.message;
  }).finally(() => {
    copy.loading = false;
    if (copy.id === id) ui.render();
  });
}

export const claudeCopyView = {
  id: 'claude-copy', chrome: 'sheet', navKey: 'people', live: true,
  title: () => 'Use the Claude app',
  render(route) {
    const id = route.parts[1];
    if (copy.id !== id) Object.assign(copy, { id, prompt: '', partial: false, loading: false, error: '', answer: '', busy: false, copied: false });
    const r = model.getLive('Claude', id);
    const c = personOf(r);
    if (!r || !c) {
      return h`<div class="page">${subHead({ title: 'Use the Claude app', back: '#/review' })}
        ${empty('This request isn’t here anymore', 'The person it was about may have been merged or removed.')}</div>`;
    }
    const i = emailOf(r);
    const st = model.claudeStatusOf(r);
    const d = model.claudeDesktop();
    const first = firstName(c.name) || c.name;
    const title = r.kind === 'Brief me' ? 'Brief me with Claude' : 'Summarize with Claude';
    if (!['Waiting', 'Working', 'Failed', 'Cancelled'].includes(st)) {
      return h`<div class="sheet">${sheetHead({ title, close: backTo(r) })}
        <div class="sheet-body stack">${empty('Claude already answered this one', '', h`<a class="btn" href="#/claude/${r.id}">See the suggestions</a>`)}</div></div>`;
    }
    const seen = d.seenAt ? (ymdOf(new Date(d.seenAt)) === todayYmd() ? 'today at ' + fmtTime(d.seenAt) : fmtDate(d.seenAt) + ' at ' + fmtTime(d.seenAt)) : '';
    return h`<div class="sheet claude-copy">
      ${sheetHead({ title, close: backTo(r) })}
      <div class="sheet-body stack">
        <section class="claude-source">
          <p class="meta">${r.kind === 'Brief me' ? c.name + ' · from everything Skyway has logged' : (r.kind === 'Transcript' ? recordingLine(r) : emailLine(i, c))}</p>
          <b>${r.kind === 'Brief me' ? 'Briefing' : (r.kind === 'Transcript' ? aboutWords(r, i) : (i && i.subject) || '(No subject)')}</b>
        </section>
        ${d.online && st !== 'Failed' ? '' : h`<div class="note ${d.online ? '' : 'warn'}"><span>${icon(d.online ? 'clock' : 'cloudOff', 18)}</span><div>
          <p><b>${d.online ? 'Your desktop is on' : (d.everSeen ? 'Your desktop is offline' : 'Your desktop isn’t set up for Claude yet')}</b></p>
          <p>${d.everSeen && !d.online ? 'Last seen ' + seen + '. ' : ''}${st === 'Failed' ? '' : 'Your request is saved and runs as soon as the desktop is back.'}</p>
          ${st === 'Failed' ? '' : h`<p class="note-actions"><button class="btn small secondary" data-act="keep-waiting">Keep waiting</button></p>`}</div></div>`}
        <h2 class="h2">Or use the Claude app on this phone</h2>
        <ol class="copy-steps">
          <li><span class="num">1</span><div><b>Copy the request</b>
            <p class="muted small">${r.kind === 'Brief me' ? 'What Skyway knows about ' + first + ', and instructions for Claude.'
    : (r.kind === 'Transcript' ? 'The transcript, what Skyway knows about ' + first + ', and instructions for Claude.'
      : 'The email, ' + first + '’s history in Skyway, and instructions for Claude.')}</p>
            ${copy.error ? h`<p class="small danger-text">${copy.error}</p>` : ''}
            <button type="button" class="btn small" data-act="copy-request" ${copy.prompt ? '' : 'disabled'}>${icon('copy', 16)}${copy.loading ? 'Getting it ready…' : (copy.copied ? 'Copied' : 'Copy request')}</button>
            ${copy.partial ? h`<p class="muted small">The Claude app gets this St. Thomas email’s first lines; your desktop has the full text.</p>` : ''}</div></li>
          <li><span class="num">2</span><div><b>Paste it into a new chat</b>
            <a class="btn small secondary" href="${CLAUDE_APP}" target="_blank" rel="noopener">Open the Claude app${icon('external', 14)}</a></div></li>
          <li><span class="num">3</span><div><b>Copy Claude’s whole answer and paste it here</b>
            <form data-form="paste" class="stack tight">
              <textarea name="answer" rows="6" data-skip aria-label="Claude’s answer" placeholder="Paste Claude’s answer">${copy.answer}</textarea>
              <button class="btn block" type="submit" ${copy.busy ? 'disabled' : ''}>${copy.busy ? 'Reading it…' : 'Show the suggestions'}</button>
            </form></div></li>
        </ol>
        <p class="muted small">Skyway reads the block at the end of Claude’s answer and shows the suggestions for you to approve, the same as when your desktop does it.</p>
      </div>
    </div>`;
  },
  mount(el, route) {
    const id = route.parts[1];
    const r = model.getLive('Claude', id);
    if (r && !copy.prompt && !copy.loading && !copy.error && ['Waiting', 'Working', 'Failed', 'Cancelled'].includes(model.claudeStatusOf(r))) loadPrompt(id);
  },
  input(el) {
    if (el.name === 'answer') copy.answer = el.value;
  },
  async submit(form, ev, route) {
    if (form.dataset.form !== 'paste') return;
    const text = String(form.answer.value || '');
    if (!text.trim()) {
      toast('Paste Claude’s answer first.', { warn: true });
      return;
    }
    copy.answer = text;
    copy.busy = true;
    ui.render();
    try {
      await sync.claudePaste(route.parts[1], text);
      copy.answer = '';
      ui.replace('#/claude/' + route.parts[1]);
    } catch (err) {
      if (err.code === 'already') {
        ui.replace('#/claude/' + route.parts[1]);
        return;
      }
      toast(err.code === 'offline' ? 'You’re offline. Your paste is still here; try again when you’re connected.' : err.message, { warn: true, ms: 8000 });
    } finally {
      copy.busy = false;
      if (/\/copy$/.test(location.hash)) ui.render();
    }
  },
  act: {
    async 'copy-request'() {
      try {
        await navigator.clipboard.writeText(copy.prompt);
        copy.copied = true;
        toast('Copied. Paste it into a new chat in the Claude app.');
        ui.render();
      } catch (err) {
        toast('Your browser wouldn’t copy it. Try again, or use your desktop.', { warn: true });
      }
    },
    'keep-waiting'(el, ev, route) {
      const r = model.getLive('Claude', route.parts[1]);
      ui.back(backTo(r));
    }
  }
};

/* ---------------------------------------------------------- settings */

function setRow(label, detail, control) {
  return h`<div class="setrow"><span class="main"><b>${label}</b>${detail ? h`<small>${detail}</small>` : ''}</span>${control || ''}</div>`;
}

function switchFor(key, label) {
  return h`<button type="button" class="switch" role="switch" aria-checked="${model.settingBool(key)}" aria-label="${label}"
    data-act="toggle-setting" data-key="${key}"><span></span></button>`;
}

/** How your desktop is doing, for Settings: { tone, chip, text }. */
export function claudeState() {
  if (!sync.brainAtLeast('1.6.0')) return { tone: 'quiet', chip: 'Needs update', text: 'Claude summaries need brain version 1.6.0. Follow step 8 of the setup guide.' };
  if (!model.claudeOn()) return { tone: 'quiet', chip: 'Off', text: 'Off. Nothing goes to Claude.' };
  const d = model.claudeDesktop();
  if (!d.everSeen) return { tone: 'warn', chip: 'Not set up', text: 'Your desktop hasn’t checked in about Claude yet. Step 8 of the setup guide sets it up.' };
  if (!d.online) return { tone: 'warn', chip: 'Offline', text: 'Your desktop was last seen ' + fmtDate(d.seenAt) + ' at ' + fmtTime(d.seenAt) + '. Requests wait until it’s back.' };
  if (!d.ready) return { tone: 'warn', chip: 'Problem', text: d.problem || 'Claude Code isn’t ready on your desktop.' };
  return { tone: 'ok', chip: 'Ready', text: 'Claude Code' + (d.version ? ' ' + d.version : '') + ', signed in with your Claude plan' };
}

const MODELS = [['sonnet', 'Sonnet'], ['opus', 'Opus'], ['haiku', 'Haiku']];

function claudeRows() {
  const st = claudeState();
  const cur = String(model.setting('claudeModel') || 'sonnet').toLowerCase();
  const models = MODELS.some(([v]) => v === cur) ? MODELS : MODELS.concat([[cur, cur]]);
  const n = model.claudeThisMonth();
  const tone = st.tone === 'warn' ? 'late' : (st.tone === 'ok' ? 'soon' : 'quiet');
  return h`
    ${setRow('Summarize with Claude', 'Adds Summarize and Brief me buttons. Nothing goes to Claude until you tap one.', switchFor('claudeOn', 'Summarize with Claude'))}
    ${setRow('Desktop PC', st.text, chip(st.chip, tone))}
    ${setRow('Model', 'Used for summaries and briefings. Sonnet suits most; Opus is slower and uses more of your plan.', h`<select class="pill-select" data-setting="claudeModel" aria-label="Model">
      ${models.map(([v, l]) => h`<option value="${v}" ${v === cur ? 'selected' : ''}>${l}</option>`)}</select>`)}
    ${setRow('If the desktop is off', 'Wait, or offer to copy the request to the Claude app', h`<select class="pill-select" data-setting="claudeOffer" aria-label="If the desktop is off">
      <option value="TRUE" ${model.settingBool('claudeOffer') ? 'selected' : ''}>Ask me</option>
      <option value="FALSE" ${model.settingBool('claudeOffer') ? '' : 'selected'}>Just wait</option></select>`)}
    ${setRow('This month', 'Each one counts toward your Claude plan’s usage', h`<span class="setval">${plural(n, 'request')}</span>`)}`;
}

/** The card on the main Settings screen. */
export function claudeSettingsCard() {
  const st = claudeState();
  const rec = recordingsState();
  const tone = st.tone === 'warn' || rec.tone === 'warn' ? 'late' : (st.tone === 'ok' || rec.tone === 'ok' ? 'soon' : 'quiet');
  const label = st.tone === 'warn' || rec.tone === 'warn' ? 'Check' : (st.tone === 'ok' || rec.tone === 'ok' ? 'On' : 'Off');
  return h`<section class="card" id="claude">
    <div class="card-head"><h2>Claude and recordings</h2>${chip(label, tone)}</div>
    <p class="card-body muted small">Optional. Summaries and suggested tasks from Claude, and transcripts of meetings you record, all on your desktop.</p>
    ${setRow('Claude summaries', st.text)}
    ${setRow('Meeting recordings', rec.text)}
    <div class="card-body"><a class="btn small secondary" href="#/settings/claude">Open settings</a></div>
  </section>`;
}

export const claudeSettingsView = {
  id: 'settings-claude', chrome: 'sub', navKey: 'settings', live: true,
  title: () => 'Claude and recordings',
  render() {
    return h`<div class="page narrow">
      ${subHead({ title: 'Claude and recordings', back: '#/settings' })}
      <p class="muted">Both are optional. With them off, Skyway works exactly as it does now.</p>
      <section class="block"><h2 class="group-label">Claude summaries and tasks</h2>
        <div class="card">${sync.brainAtLeast('1.6.0') ? claudeRows() : h`<p class="card-body muted">${claudeState().text}</p>`}</div></section>
      <section class="block"><h2 class="group-label">Meeting recordings</h2>
        <div class="card">${recordingsRows()}</div></section>
      <section class="card">
        <div class="card-head"><h2>One setting in Claude itself</h2></div>
        <p class="card-body">In the Claude app, open Settings › Privacy and turn off Help improve Claude. Then what you summarize isn’t used for training and is kept for 30 days. The same setting covers Claude Code on your desktop.</p>
      </section>
    </div>`;
  },
  async change(el) {
    const key = el.dataset.setting;
    if (!key) return;
    await store.save('Settings', { id: key, value: el.value });
    toast('Saved. Your other devices get it at their next sync.');
  },
  act: Object.assign({}, recordingsSettingActs, {
    async 'toggle-setting'(el) {
      const key = el.dataset.key;
      const on = !model.settingBool(key);
      await store.save('Settings', { id: key, value: on ? 'TRUE' : 'FALSE' });
      toast(on ? 'On. Summarize and Brief me show on people’s pages.' : 'Off. The buttons are gone and nothing goes to Claude.');
    }
  })
};
