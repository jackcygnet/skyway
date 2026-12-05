// Skyway app · what the data means: due dates, statuses, lists, duplicates.
// Due dates are worked out here the same way the brain does it, so they're
// right on this device even before it syncs.

import * as store from './store.js';
import {
  parseCadence, addCadence, ymdOf, todayYmd, addDays, daysBetween, fmtDate, fmtDay,
  lastNameKey, normalizeEmail, parseYmd, mailboxKey, emailDomain, plural, fmtTime
} from './util.js';

const cache = new Map();

function memo(key, fn) {
  const v = store.version() + '|' + todayYmd();
  const c = cache.get(key);
  if (c && c.v === v) return c.value;
  const value = fn();
  cache.set(key, { v, value });
  return value;
}

export function live(t) {
  return memo('live:' + t, () => Array.from(store.table(t).values()).filter((r) => !r.deleted));
}

export function getLive(t, id) {
  const r = id ? store.get(t, id) : null;
  return r && !r.deleted ? r : null;
}

/* ------------------------------------------------------------- settings */

export const DEFAULTS = {
  reminderAddress: '', remindersOn: 'TRUE', reminderHour: '7', remindersPerDay: '10', taskReminders: 'TRUE',
  'cadence.Inner circle': '6w', 'cadence.Core': '3m', 'cadence.Network': '6m',
  'cadence.On file': 'none', overdueNudgeDays: '14', replyOwedDays: '3', briefingsEnabled: 'TRUE',
  briefingHour: '7', largeEventSize: '9', recurringEventsCount: 'FALSE', skipBulk: 'TRUE',
  overrideLabel: 'Skyway', healthQuietDays: '2', weeklyBackup: 'TRUE', brainUrl: '', appUrl: '',
  notDuplicates: '', gmailOn: 'TRUE', myAddresses: '', historyYears: '2',
  claudeOn: 'FALSE', claudeModel: 'sonnet', claudeOffer: 'TRUE', recordingsOn: 'FALSE', recordingsVoiceReset: '',
  replyWords: 'let me know; can you; could you; would you; are you free; are you available; when works; what works; does that work; your thoughts; what do you think; please send; please confirm; please reply; get back to me; hear back'
};

export function setting(key) {
  const r = store.get('Settings', key);
  const v = r && r.value !== undefined && r.value !== null ? String(r.value).trim() : '';
  return v || (DEFAULTS[key] !== undefined ? DEFAULTS[key] : '');
}

export function settingNum(key) {
  const n = Number(setting(key));
  return isFinite(n) ? n : Number(DEFAULTS[key]);
}

export function settingBool(key) { return /^(true|yes|y|1)$/i.test(setting(key)); }

export const TIERS = ['Inner circle', 'Core', 'Network', 'On file'];

export function tierCadence(tier) {
  return parseCadence(setting('cadence.' + tier)) || parseCadence(DEFAULTS['cadence.' + tier]) || null;
}

export function cadenceOf(c) {
  const own = parseCadence(c.cadence);
  if (own) return own;
  return TIERS.includes(c.tier) ? tierCadence(c.tier) : null;
}

/* -------------------------------------------------------------- indexes */

function groupBy(list, key, sortFn) {
  const m = new Map();
  list.forEach((r) => {
    const k = r[key];
    if (!k) return;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  });
  if (sortFn) m.forEach((arr) => arr.sort(sortFn));
  return m;
}

const byOccurredDesc = (a, b) => String(b.occurredAt || '').localeCompare(String(a.occurredAt || ''));

export function interactionsOf(contactId) {
  return memo('ibc', () => groupBy(live('Interactions'), 'contactId', byOccurredDesc)).get(contactId) || [];
}

export function tasksOf(contactId) {
  return memo('tbc', () => groupBy(live('Tasks'), 'contactId', byDue)).get(contactId) || [];
}

export function attendanceOf(eventId) {
  return memo('abe', () => groupBy(live('Attendance'), 'eventId')).get(eventId) || [];
}

export function attendanceByContact(contactId) {
  return memo('abc', () => groupBy(live('Attendance'), 'contactId')).get(contactId) || [];
}

export function affiliationsOf(contactId) {
  return memo('afc', () => groupBy(live('Affiliations'), 'contactId')).get(contactId) || [];
}

export function affiliationsAtOrg(orgId) {
  return memo('afo', () => groupBy(live('Affiliations'), 'orgId')).get(orgId) || [];
}

export function contactsAtOrg(orgId) {
  return memo('cbo', () => groupBy(people(), 'orgId')).get(orgId) || [];
}

export function interactionsAtEvent(eventId) {
  return memo('ibe', () => groupBy(live('Interactions'), 'eventId', byOccurredDesc)).get(eventId) || [];
}

/* ------------------------------------------------------------ check-ins */

/** The latest conversation that counts as a check-in and isn't in the future. */
export function lastCheckIn(contactId) {
  const now = Date.now();
  const list = interactionsOf(contactId);
  for (const i of list) {
    if (i.countsAsCheckIn === false) continue;
    const t = Date.parse(i.occurredAt || '');
    if (!isNaN(t) && t <= now) return i;
  }
  return null;
}

/** Check-in reminder rows (snoozes, skips, emails sent) for one person. */
export function checkInReminders(contactId) {
  return (memo('rbc', () => groupBy(live('Reminders'), 'contactId')).get(contactId) || [])
    .filter((r) => (r.kind || '') === 'Check-in');
}

/*
 * The current round, worked out the way the brain does it: the last
 * check-in (or the day they were added) plus their cadence. "Skip this
 * round" (a Skipped reminder row) moves it to the skip's date. A snooze
 * keeps the due date but holds the reminder until snoozeUntil. Rows made
 * before the round began don't count.
 */
export function round(c) {
  return memo('round:' + c.id, () => {
    const cad = cadenceOf(c);
    if (!cad || cad.none) return null;
    const last = lastCheckIn(c.id);
    const base = last ? last.occurredAt : c.createdAt;
    if (!base) return null;
    const baseMs = Date.parse(base);
    const rows = checkInReminders(c.id).filter((r) => !r.createdAt || !(Date.parse(r.createdAt) < baseMs));
    let due = addCadence(ymdOf(new Date(base)), cad);
    let skip = null;
    for (let n = 0; n < 50; n++) {
      let next = null;
      rows.forEach((r) => {
        if (r.status === 'Skipped' && r.dueAt === due && r.snoozeUntil && r.snoozeUntil > due &&
          (!next || r.snoozeUntil > next.snoozeUntil)) next = r;
      });
      if (!next) break;
      skip = { row: next, from: due };
      due = next.snoozeUntil;
    }
    const inRound = rows.filter((r) => r.dueAt === due);
    let snoozedUntil = null;
    inRound.forEach((r) => {
      if (r.status === 'Snoozed' && r.snoozeUntil && (!snoozedUntil || r.snoozeUntil > snoozedUntil)) snoozedUntil = r.snoozeUntil;
    });
    return { due, cad, base, rows: inRound, snoozedUntil, skip };
  });
}

export function nextDue(c) {
  const r = round(c);
  return r ? r.due : null;
}

/** { due, days, overdue, snoozedUntil }. snoozedUntil is set only while the snooze lasts. */
export function dueInfo(c) {
  const r = round(c);
  if (!r) return null;
  const today = todayYmd();
  const days = daysBetween(today, r.due);
  return { due: r.due, days, overdue: days < 0, snoozedUntil: r.snoozedUntil && r.snoozedUntil > today ? r.snoozedUntil : null };
}

/**
 * Whether an email waiting on your reply shows as "Reply owed" yet. One you
 * marked yourself shows right away; one Skyway read from your mail waits
 * replyOwedDays, so you have time to answer before it's flagged.
 */
export function replyOwedShows(i) {
  if (!i || i.replyStatus !== 'Reply owed') return false;
  if (i.source !== 'Gmail' && i.source !== 'Outlook') return true;
  const t = Date.parse(i.occurredAt || '');
  return isNaN(t) || Date.now() - t >= settingNum('replyOwedDays') * 86400000;
}

export function replyOwedFor(contactId) {
  return interactionsOf(contactId).find(replyOwedShows) || null;
}

/** The short status shown beside a person's name. tone: late, soon, ok, new or quiet. */
export function statusOf(c) {
  if (duplicateOf(c.id)) return { text: 'Possible duplicate', tone: 'late' };
  if (replyOwedFor(c.id)) return { text: 'Reply owed', tone: 'late' };
  const d = dueInfo(c);
  if (d && d.snoozedUntil) return { text: 'Snoozed till ' + fmtDate(d.snoozedUntil), tone: 'quiet' };
  if (d && d.days < 0) return { text: (-d.days) + (d.days === -1 ? ' day' : ' days') + ' overdue', tone: 'late' };
  if (d && d.days === 0) return { text: 'Due today', tone: 'late' };
  const created = c.createdAt ? daysBetween(ymdOf(new Date(c.createdAt)), todayYmd()) : 99;
  if (created <= 7 && !interactionsOf(c.id).length) return { text: 'New', tone: 'new' };
  if (d && d.days <= 6) return { text: 'Due ' + fmtDay(d.due).split(',')[0], tone: 'soon' };
  if (d) return { text: 'Due ' + fmtDate(d.due), tone: 'quiet' };
  return { text: '', tone: 'quiet' };
}

export function dueSentence(c) {
  const d = dueInfo(c);
  if (!d) return 'No check-in reminders';
  if (d.snoozedUntil) return 'Check-in snoozed until ' + fmtDate(d.snoozedUntil);
  if (d.days < 0) return 'Check-in ' + (-d.days) + (d.days === -1 ? ' day' : ' days') + ' overdue';
  if (d.days === 0) return 'Check-in due today';
  return 'Next check-in ' + fmtDate(d.due);
}

/* ---------------------------------------------------------------- people */

export function people() {
  return memo('people', () => live('Contacts').slice().sort((a, b) => lastNameKey(a).localeCompare(lastNameKey(b))));
}

export function peopleDue(daysAhead) {
  return memo('due-list:' + daysAhead, () => people()
    .map((c) => ({ c, d: dueInfo(c) }))
    .filter((x) => x.d && x.d.days <= daysAhead && !x.d.snoozedUntil)
    .sort((a, b) => a.d.due.localeCompare(b.d.due) || lastNameKey(a.c).localeCompare(lastNameKey(b.c)))
    .map((x) => x.c));
}

export function needsAttention(c) {
  const d = dueInfo(c);
  return !!((d && d.days <= 7 && !d.snoozedUntil) || replyOwedFor(c.id) || duplicateOf(c.id));
}

export function contactLine(c) {
  return [c.title, orgName(c.orgId)].filter(Boolean).join(' · ');
}

export function contactSearchText(c) {
  return [c.name, c.sortName, orgName(c.orgId), c.title, c.whatTheyDo, (c.emails || []).join(' '), (c.tags || []).join(' '),
    c.personalNotes, c.howMet, c.city, (c.schools || []).join(' '), c.phone];
}

/* ---------------------------------------------------------- organizations */

export function orgName(id) {
  const o = id ? store.get('Organizations', id) : null;
  return o ? o.name : '';
}

export function orgs() {
  return memo('orgs', () => live('Organizations').slice().sort((a, b) =>
    String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' })));
}

export function findOrgByName(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return null;
  return orgs().find((o) => String(o.name || '').trim().toLowerCase() === n) || null;
}

/* ------------------------------------------------------------------- tasks */

function byDue(a, b) {
  const x = a.dueAt || '9999-99-99', y = b.dueAt || '9999-99-99';
  return x.localeCompare(y) || String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
}

export function isOpen(t) { return !t.status || t.status === 'Open'; }

export function openTasks() {
  return memo('open-tasks', () => live('Tasks').filter(isOpen).sort(byDue));
}

export function doneTasks(limit) {
  return memo('done-tasks', () => live('Tasks').filter((t) => !isOpen(t))
    .sort((a, b) => String(b.doneAt || b.updatedAt || '').localeCompare(String(a.doneAt || a.updatedAt || ''))))
    .slice(0, limit || 30);
}

export function taskBucket(t) {
  if (!t.dueAt) return 'No date';
  const days = daysBetween(todayYmd(), t.dueAt);
  if (days < 0) return 'Overdue';
  if (days === 0) return 'Today';
  if (days <= 7) return 'This week';
  return 'Later';
}

/* ------------------------------------------------------------------ events */

function startOfToday() { return new Date(new Date().toDateString()).getTime(); }

export function eventsUpcoming(days) {
  const from = startOfToday();
  const to = days ? from + days * 86400000 : Infinity;
  return live('Events').filter((e) => {
    const t = Date.parse(e.startAt || '');
    return !isNaN(t) && t >= from && t < to;
  }).sort((a, b) => String(a.startAt).localeCompare(String(b.startAt)));
}

export function eventsPast() {
  const from = startOfToday();
  return live('Events').filter((e) => {
    const t = Date.parse(e.startAt || '');
    return isNaN(t) || t < from;
  }).sort((a, b) => String(b.startAt || '').localeCompare(String(a.startAt || '')));
}

/** People at an event: everyone on its attendance list or with a conversation logged to it. */
export function eventPeople(eventId) {
  const ids = new Set();
  attendanceOf(eventId).forEach((a) => ids.add(a.contactId));
  interactionsAtEvent(eventId).forEach((i) => ids.add(i.contactId));
  return Array.from(ids).map((id) => getLive('Contacts', id)).filter(Boolean)
    .sort((a, b) => lastNameKey(a).localeCompare(lastNameKey(b)));
}

export function eventsOfContact(contactId) {
  const ids = new Set();
  attendanceByContact(contactId).forEach((a) => ids.add(a.eventId));
  interactionsOf(contactId).forEach((i) => { if (i.eventId) ids.add(i.eventId); });
  return Array.from(ids).map((id) => getLive('Events', id)).filter(Boolean)
    .sort((a, b) => String(b.startAt || '').localeCompare(String(a.startAt || '')));
}

/** The event that event mode is tagging, if it's on. It switches itself off after 12 hours. */
export function eventMode() {
  const m = store.meta('eventMode');
  if (!m || !m.eventId) return null;
  if (m.startedAt && Date.now() - Date.parse(m.startedAt) > 12 * 3600 * 1000) return null;
  return getLive('Events', m.eventId);
}

/* -------------------------------------------------------------- duplicates */

function normName(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Pairs of contacts that look like the same person, minus pairs you've marked as different. */
export function duplicatePairs() {
  return memo('dupes', () => {
    const dismissed = new Set(notDuplicateKeys());
    const list = people();
    const seen = new Map();
    const add = (a, b, reason) => {
      if (a.id === b.id) return;
      const [x, y] = a.id < b.id ? [a, b] : [b, a];
      const key = x.id + '|' + y.id;
      if (dismissed.has(key) || seen.has(key)) return;
      seen.set(key, { a: x, b: y, reason, key });
    };
    const byEmail = new Map();
    list.forEach((c) => (c.emails || []).forEach((e) => {
      const k = normalizeEmail(e);
      if (!k) return;
      if (byEmail.has(k)) add(byEmail.get(k), c, 'Same email address');
      else byEmail.set(k, c);
    }));
    const byName = new Map();
    list.forEach((c) => {
      const n = normName(c.name);
      if (!n) return;
      if (byName.has(n)) add(byName.get(n), c, 'Same name');
      else byName.set(n, c);
    });
    const byLast = new Map();
    list.forEach((c) => {
      const parts = normName(c.name).split(' ');
      if (parts.length < 2) return;
      const last = parts[parts.length - 1];
      if (!byLast.has(last)) byLast.set(last, []);
      byLast.get(last).push({ c, first: parts[0] });
    });
    byLast.forEach((arr) => {
      for (let i = 0; i < arr.length; i++) {
        for (let j = i + 1; j < arr.length; j++) {
          const p = arr[i], q = arr[j];
          if (p.first === q.first) continue;
          const prefix = p.first.startsWith(q.first) || q.first.startsWith(p.first);
          const sameOrg = p.c.orgId && p.c.orgId === q.c.orgId && p.first.charAt(0) === q.first.charAt(0);
          if (prefix || sameOrg) add(p.c, q.c, 'Similar name');
        }
      }
    });
    return Array.from(seen.values());
  });
}

/** Pairs marked "not the same person", kept in the Sheet's Settings tab so every device knows. */
export function notDuplicateKeys() {
  return setting('notDuplicates').split(/[;\s]+/).filter((k) => /^[a-z]{3}_\w+\|[a-z]{3}_\w+$/.test(k));
}

export function duplicateOf(id) {
  return duplicatePairs().find((p) => p.a.id === id || p.b.id === id) || null;
}

/* ------------------------------------------------------------ review queue */

/** Contacts by every address they have, the way the brain matches them. */
export function contactByEmail(email) {
  const k = mailboxKey(email);
  if (!k) return null;
  return memo('cbe', () => {
    const m = new Map();
    people().forEach((c) => (c.emails || []).forEach((e) => {
      const key = mailboxKey(e);
      if (key && !m.has(key)) m.set(key, c);
    }));
    return m;
  }).get(k) || null;
}

/**
 * New addresses waiting for you, newest first. One that's already on a
 * contact (you added them some other way) is left out; the brain marks it
 * Linked at its next check.
 */
export function reviewSenders() {
  return memo('review-senders', () => live('ReviewQueue')
    .filter((r) => (r.status || 'Pending') === 'Pending' && r.email && !contactByEmail(r.email))
    .sort((a, b) => String(b.lastSeenAt || b.createdAt || '').localeCompare(String(a.lastSeenAt || a.createdAt || ''))));
}

/** Emails from contacts where Skyway couldn't tell whether you owe a reply, newest first. */
export function unsureEmails() {
  return memo('unsure', () => live('Interactions')
    .filter((i) => i.replyStatus === 'Unsure' && getLive('Contacts', i.contactId))
    .sort(byOccurredDesc));
}

export function reviewCounts() {
  return memo('review-counts', () => {
    const senders = reviewSenders().length;
    const unsure = unsureEmails().length;
    const dupes = duplicatePairs().length;
    const claude = claudeReady().length;
    const recordings = recordingsToReview().length;
    return { senders, unsure, dupes, claude, recordings, total: senders + unsure + dupes + claude + recordings };
  });
}

/** Rows on the Filters tab of one kind: Ignore sender, Ignore domain or Always allow. Newest first. */
export function filtersOf(kind) {
  return live('Filters').filter((f) => f.kind === kind && f.value)
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

/** The filter rule that applies to an address, as the brain decides it: 'ignore', 'allow' or ''. */
export function filterFor(email) {
  const k = mailboxKey(email);
  const domain = emailDomain(k);
  let best = null;
  live('Filters').forEach((f) => {
    if (!f.value || !['Ignore sender', 'Ignore domain', 'Always allow'].includes(f.kind)) return;
    const v = String(f.value).trim().toLowerCase().replace(/^@/, '');
    const exact = v.includes('@');
    const hit = exact ? mailboxKey(v) === k : (domain === v || domain.endsWith('.' + v));
    if (!hit) return;
    const at = Date.parse(f.updatedAt || f.createdAt || '') || 0;
    if (!best || (exact && !best.exact) || (exact === best.exact && at >= best.at)) best = { exact, at, f };
  });
  return best ? (best.f.kind === 'Always allow' ? 'allow' : 'ignore') : '';
}

/**
 * What Skyway logged by itself lately, for Today: emails from Gmail (one
 * line per email, even when several contacts were on it) and new senders
 * it sent to the review queue. Newest first.
 */
export function autoLogged(days, limit) {
  const since = Date.now() - days * 86400000;
  const items = [];
  const groups = new Set();
  live('Interactions').forEach((i) => {
    if (i.source !== 'Gmail' && i.source !== 'Outlook' && i.source !== 'Calendar') return;
    const t = Date.parse(i.occurredAt || '');
    if (isNaN(t) || t < since) return;
    if (i.groupId) {
      if (groups.has(i.groupId)) return;
      groups.add(i.groupId);
    }
    const c = getLive('Contacts', i.contactId);
    if (c) items.push({ kind: 'logged', at: i.occurredAt, i, c });
  });
  reviewSenders().forEach((r) => {
    const t = Date.parse(r.lastSeenAt || '');
    if (!isNaN(t) && t >= since) items.push({ kind: 'queued', at: r.lastSeenAt, r });
  });
  return items.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, limit || 5);
}

/**
 * Meetings from your calendar that ended in the last few days and have no
 * notes yet, one per meeting (a group meeting has a row per person).
 * Newest first. skipped: keys you said Not now to, on this device.
 */
export function meetingsToNote(days, skipped) {
  const since = Date.now() - days * 86400000;
  const now = Date.now() + 60000;
  const all = memo('meetings', () => {
    const byKey = new Map();
    live('Interactions').forEach((i) => {
      if (i.source !== 'Calendar') return;
      const key = i.groupId || i.id;
      const m = byKey.get(key) || { key, i, rows: [] };
      m.rows.push(i);
      byKey.set(key, m);
    });
    return Array.from(byKey.values()).map((m) => Object.assign(m, {
      at: m.i.occurredAt,
      noted: m.rows.some((x) => String(x.notes || '').trim()),
      people: m.rows.map((x) => getLive('Contacts', x.contactId)).filter(Boolean)
    })).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  });
  return all.filter((m) => {
    const t = Date.parse(m.at || '');
    return !isNaN(t) && t >= since && t <= now && !m.noted && m.people.length && !(skipped && skipped.has(m.key));
  });
}

/* ------------------------------------------------------------ past history */
// Step 6: emails and meetings from before you added someone. The brain finds
// them (PastHistory tab); you choose which go into their history.

function pastOf(contactId) {
  return memo('pbc', () => groupBy(live('PastHistory'), 'contactId', byOccurredDesc)).get(contactId) || [];
}

/** Found items still waiting for you, newest first. Ones already in their history (added another way) are left out. */
export function pastFound(contactId) {
  return memo('past-found:' + contactId, () => {
    const have = new Set(interactionsOf(contactId).map((i) => i.externalId).filter(Boolean));
    return pastOf(contactId).filter((p) => (p.status || 'Found') === 'Found' && !(p.externalId && have.has(p.externalId)));
  });
}

/** Items you chose that the brain hasn't added yet (it does at the next sync). */
export function pastAdding(contactId) {
  return pastOf(contactId).filter((p) => p.status === 'Add');
}

/** Everyone with found items waiting, most first. */
export function peopleWithPast() {
  return memo('past-people', () => people().map((c) => ({ c, n: pastFound(c.id).length })).filter((x) => x.n)
    .sort((a, b) => b.n - a.n || lastNameKey(a.c).localeCompare(lastNameKey(b.c))));
}

/**
 * What adding these items would do to the check-in clock: the latest one
 * that counts, compared with their last check-in now, and the due date
 * that follows. null if none of them count.
 */
export function pastPreview(c, items) {
  const now = Date.now();
  let latest = null;
  items.forEach((p) => {
    if (p.countsAsCheckIn === false) return;
    const t = Date.parse(p.occurredAt || '');
    if (isNaN(t) || t > now) return;
    if (!latest || t > Date.parse(latest.occurredAt)) latest = p;
  });
  if (!latest) return null;
  const cur = lastCheckIn(c.id);
  const moves = !cur || Date.parse(latest.occurredAt) > Date.parse(cur.occurredAt);
  const last = moves ? latest.occurredAt : cur.occurredAt;
  const cad = cadenceOf(c);
  const due = cad && !cad.none ? addCadence(ymdOf(new Date(last)), cad) : null;
  return { last, moves, due, overdue: !!(due && due < todayYmd()) };
}

/* ---------------------------------------------------------------- Claude */
// Step 8: summaries, briefings and suggested tasks you asked Claude for. The
// brain keeps each request on its Claude tab; nothing is added to Skyway
// until you choose it.

export function claudeOn() { return settingBool('claudeOn'); }

/** An email Skyway read itself (Gmail or St. Thomas), so the brain can find the whole thread again. */
export function canSummarize(i) {
  return !!i && i.type === 'Email' && (i.source === 'Gmail' || i.source === 'Outlook') && !!(i.threadId || i.externalId);
}

/** A request's status here: one you reviewed while offline counts as finished. */
export function claudeStatusOf(r) {
  if (!r) return '';
  const done = (store.meta('claudeDone') || {})[r.id];
  if (done && r.status === 'Ready') return done.added && Object.keys(done.added).some((k) => done.added[k]) ? 'Done' : 'Skipped';
  return r.status || 'Waiting';
}

export function claudeOpen(r) { return ['Waiting', 'Working'].includes(claudeStatusOf(r)); }

export function claudeRequests() {
  return memo('claude', () => live('Claude').slice()
    .sort((a, b) => String(b.requestedAt || '').localeCompare(String(a.requestedAt || ''))));
}

function claudeIndex() {
  return memo('claude-index', () => {
    const byEmail = new Map();
    const byPerson = new Map();
    claudeRequests().forEach((r) => {
      // Summarize (an email) and Transcript (a recorded conversation) are both about one history entry.
      if ((r.kind === 'Summarize' || r.kind === 'Transcript') && r.interactionId && !byEmail.has(r.interactionId)) byEmail.set(r.interactionId, r);
      if (r.kind === 'Brief me' && r.contactId && !byPerson.has(r.contactId)) byPerson.set(r.contactId, r);
    });
    return { byEmail, byPerson };
  });
}

/** The newest request about an email, or a recorded conversation. */
export function claudeForEmail(interactionId) { return claudeIndex().byEmail.get(interactionId) || null; }

/** The newest briefing about a person. */
export function claudeBriefing(contactId) { return claudeIndex().byPerson.get(contactId) || null; }

/** Answers waiting for you to review, newest first. */
export function claudeReady() {
  return memo('claude-ready', () => claudeRequests().filter((r) => claudeStatusOf(r) === 'Ready' && getLive('Contacts', r.contactId)));
}

/** Claude's suggestions in a request: { tasks, dates, points }. */
export function claudeSuggestions(r) {
  let s = {};
  try { s = JSON.parse((r && r.suggestions) || '{}') || {}; } catch (err) { s = {}; }
  const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object' || typeof x === 'string') : []);
  return { tasks: list(s.tasks), dates: list(s.dates), points: list(s.points).map(String) };
}

/** "A summary, 2 tasks and 1 date" */
export function claudeWhat(r) {
  const s = claudeSuggestions(r);
  const parts = [];
  if (String((r && r.summary) || '').trim()) parts.push(r && r.kind === 'Brief me' ? 'a briefing' : 'a summary');
  if (s.tasks.length) parts.push(plural(s.tasks.length, 'task'));
  if (s.dates.length) parts.push(plural(s.dates.length, 'date'));
  if (!parts.length) return 'Nothing to add';
  const text = parts.length < 2 ? parts[0] : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * How your desktop last reported, as of this device's last sync: on means
 * Claude summaries are on; online, that the desktop had checked in within
 * a few minutes of that sync; ready, that Claude Code was ready there too.
 */
export function claudeDesktop() {
  const d = store.meta('claude') || {};
  const seen = Date.parse(d.seenAt || '');
  const at = Date.parse(store.meta('claudeAt') || '') || Date.now();
  const online = !isNaN(seen) && at - seen < 4 * 60000;
  return {
    on: claudeOn(), known: !!store.meta('claude'), seenAt: d.seenAt || '', everSeen: !isNaN(seen), online,
    ready: online && !!d.ready, version: d.version || '', problem: d.problem || '', model: d.model || setting('claudeModel')
  };
}

/** Requests Claude answered this month. Each counts toward your Claude plan's usage. */
export function claudeThisMonth() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  return live('Claude').filter((r) => ['Ready', 'Done', 'Skipped'].includes(r.status) &&
    Date.parse(r.finishedAt || r.requestedAt || '') >= start).length;
}

/* ------------------------------------------------------------ recordings */
// Step 9: conversations you recorded, transcribed on your desktop. The brain
// keeps them on its Recordings tab, and the app changes them only through
// the brain's requests.

export function recordingsOn() { return settingBool('recordingsOn'); }

export function recStatusOf(r) { return (r && r.status) || 'Waiting'; }

function byRecorded(a, b) {
  return String(b.recordedAt || b.createdAt || '').localeCompare(String(a.recordedAt || a.createdAt || ''));
}

/** Recordings on their way, waiting for you, or that didn't work. Newest first. */
export function recordingsInQueue() {
  return memo('rec-queue', () => live('Recordings')
    .filter((r) => ['Waiting', 'Transcribing', 'Ready', 'Failed'].includes(recStatusOf(r))).sort(byRecorded));
}

/** The ones that need you: Ready to check, or Failed. */
export function recordingsToReview() {
  return memo('rec-review', () => recordingsInQueue().filter((r) => ['Ready', 'Failed'].includes(recStatusOf(r))));
}

/** A recording your desktop is still working on, so the app looks for news more often. */
export function recordingsBusy() {
  return recordingsInQueue().some((r) => ['Waiting', 'Transcribing'].includes(recStatusOf(r)));
}

/** The saved recordings a history entry has: usually one, more if a meeting was recorded in parts. Oldest first. */
export function recordingsFor(interactionId) {
  const idx = memo('rec-index', () => {
    const m = new Map();
    live('Recordings').filter((r) => recStatusOf(r) === 'Saved')
      .sort((a, b) => String(a.recordedAt || '').localeCompare(String(b.recordedAt || '')))
      .forEach((r) => {
        (r.interactionIds || []).forEach((id) => {
          if (!id) return;
          if (!m.has(id)) m.set(id, []);
          m.get(id).push(r);
        });
      });
    return m;
  });
  return (interactionId && idx.get(interactionId)) || [];
}

/** The saved recording a history entry belongs to (the first, if it has more), or null. */
export function recordingFor(interactionId) { return recordingsFor(interactionId)[0] || null; }

function parseJson(s, dflt) {
  try {
    const v = JSON.parse(s || '');
    return v === null || v === undefined ? dflt : v;
  } catch (err) {
    return dflt;
  }
}

/** The voices your desktop heard: [{ label, seconds, share, quote, you }]. */
export function recSpeakers(r) {
  const v = parseJson(r && r.speakers, []);
  return Array.isArray(v) ? v.filter((s) => s && typeof s === 'object' && s.label) : [];
}

/** Who each speaker is: { "Speaker 1": "me" | "other" | a contact id }. */
export function recLabels(r) {
  const v = parseJson(r && r.labels, {});
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}

/** The people a saved recording was with. */
export function recPeople(r) {
  return ((r && r.contactIds) || []).map((id) => getLive('Contacts', id)).filter(Boolean);
}

/** A speaker's name for the screen: You, the person's name, or their number. */
export function speakerName(label, labels) {
  const v = (labels || {})[label];
  if (v === 'me') return 'You';
  if (v && v !== 'other') {
    const c = getLive('Contacts', v);
    if (c) return c.name;
  }
  return label;
}

/** "Coffee with Maria Okafor", from the meeting you chose, or who it was with. */
export function recTitle(r) {
  const e = r && r.eventId ? getLive('Events', r.eventId) : null;
  if (e && e.name) return e.name;
  const people = recPeople(r);
  return people.length ? 'Conversation with ' + people.map((c) => c.name).join(', ') : 'Recorded conversation';
}

/**
 * How your desktop last reported about recordings, as of this device's last
 * sync. It looks every 5 minutes, so it counts as online if it looked in the
 * 15 minutes before that sync.
 */
export function recDesktop() {
  const d = store.meta('recordings') || {};
  const seen = Date.parse(d.seenAt || '');
  const at = Date.parse(store.meta('recordingsAt') || '') || Date.now();
  const online = !isNaN(seen) && at - seen < 15 * 60000;
  return {
    on: recordingsOn(), known: !!store.meta('recordings'), seenAt: d.seenAt || '', everSeen: !isNaN(seen), online,
    ready: online && !!d.ready, engine: d.engine || '', problem: d.problem || '', voice: !!d.voice, version: d.version || ''
  };
}

/* ------------------------------------------------------------------- misc */

/** Starts at midnight and lasts a day or more: an all-day event, the brain's rule too. */
export function isAllDay(e) {
  const s = new Date(e && e.startAt || '');
  const end = Date.parse(e && e.endAt || '');
  return !isNaN(s.getTime()) && s.getHours() === 0 && s.getMinutes() === 0 && !isNaN(end) && end - s.getTime() >= 23 * 3600000;
}

/** "9:30 AM", or "All day". */
export function eventTime(e) {
  return isAllDay(e) ? 'All day' : fmtTime(e && e.startAt);
}

export function healthRows() {
  return live('Health').slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
}

export function counts() {
  return memo('counts', () => ({
    people: people().length,
    orgs: orgs().length,
    openTasks: openTasks().length,
    events: live('Events').length
  }));
}

export function isYmd(s) { return !!parseYmd(s); }
export { addDays };
