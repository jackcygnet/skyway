// Skyway app · the dashboard's numbers, worked out on this device: check-ins
// over time, how you keep in touch, who's going cold, people by tier.
// A check-in is any conversation that restarts someone's check-in clock:
// one per person, so a coffee with two people is two check-ins.

import * as model from './model.js';
import {
  ymdOf, todayYmd, addDays, addMonths, daysBetween, ymdToLocalDate, fmtDate, fmtDay, plural, lastNameKey
} from './util.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/* ----------------------------------------------------------------- ranges */

/** The time range choices. The middle one is 8 weeks on a phone and 12 on a computer. */
export function rangeChoices(desktop) {
  return [['4w', '4 weeks'], ['mid', desktop ? '12 weeks' : '8 weeks'], ['year', 'Year']];
}

export function normRange(v) { return v === '4w' || v === 'year' ? v : 'mid'; }

/** "last 12 weeks", with the number and unit kept on one line. */
export function rangeLabel(range, desktop) {
  const r = normRange(range);
  if (r === 'year') return 'last 12\u00a0months';
  return 'last ' + (r === '4w' ? 4 : (desktop ? 12 : 8)) + '\u00a0weeks';
}

/** The Monday on or before a day. */
export function weekStart(ymd) {
  const d = ymdToLocalDate(ymd);
  return addDays(ymd, -((d.getDay() + 6) % 7));
}

/**
 * The chart's periods, oldest first: { start, end, short, full }, where end
 * is the day after. Weeks start on Monday and end with this one; the year
 * is the last 12 months, this one included.
 */
export function periods(range, desktop, today) {
  const t = today || todayYmd();
  const r = normRange(range);
  const out = [];
  if (r === 'year') {
    const first = t.slice(0, 8) + '01';
    for (let k = 11; k >= 0; k--) {
      const start = addMonths(first, -k);
      const m = +start.slice(5, 7) - 1;
      out.push({ start, end: addMonths(first, -k + 1), short: MONTHS[m], full: MONTHS[m] + ' ' + start.slice(0, 4) });
    }
    return out;
  }
  const n = r === '4w' ? 4 : (desktop ? 12 : 8);
  const ws = weekStart(t);
  for (let k = n - 1; k >= 0; k--) {
    const start = addDays(ws, -7 * k);
    out.push({ start, end: addDays(start, 7), short: (+start.slice(5, 7)) + '/' + (+start.slice(8, 10)), full: fmtDate(start) });
  }
  return out;
}

/** A round top for the chart's scale, with a whole number halfway up. */
export function niceMax(v) {
  const steps = [4, 8, 12, 16, 20, 30, 40, 60, 80, 100, 120, 160, 200, 300, 400, 600, 800, 1000];
  for (const s of steps) if (v <= s) return s;
  return Math.ceil(v / 1000) * 1000;
}

/* -------------------------------------------------------------- check-ins */

/** How the conversation types are grouped, in the order they're shown. The first four always show. */
export const TYPE_GROUPS = [
  ['Email', ['Email']],
  ['Coffee and meetings', ['Coffee', 'Meeting', 'Video call']],
  ['Events', ['Event']],
  ['Calls', ['Call']],
  ['Texts', ['Text']],
  ['Other', ['Other']]
];

export function typeGroup(type) {
  const g = TYPE_GROUPS.find(([, types]) => types.includes(type));
  return g ? g[0] : 'Other';
}

/** Check-ins from a day on, for people still in Skyway, none in the future: [{ i, ymd }]. */
export function checkInsFrom(fromYmd) {
  const now = Date.now();
  const out = [];
  model.live('Interactions').forEach((i) => {
    if (i.countsAsCheckIn === false) return;
    const t = Date.parse(i.occurredAt || '');
    if (isNaN(t) || t > now) return;
    const ymd = ymdOf(new Date(t));
    if (ymd < fromYmd || !model.getLive('Contacts', i.contactId)) return;
    out.push({ i, ymd });
  });
  return out;
}

/* ------------------------------------------------------------ going cold */

export const COLD_DAYS = 14;

const MEAL = /\b(coffee|lunch|breakfast|brunch|dinner|drinks?|tea|happy hour)\b/i;

/** "Coffee", "Lunch" or "Meeting", from an event's name. */
export function meetingWord(name) {
  const m = MEAL.exec(String(name || ''));
  if (!m) return 'Meeting';
  const w = m[1].toLowerCase() === 'drink' ? 'drinks' : m[1].toLowerCase();
  return w.charAt(0).toUpperCase() + w.slice(1);
}

/** "today", "tomorrow", "Thu" or "Dec 9". */
export function whenWord(v, today) {
  const d = new Date(v);
  const days = daysBetween(today || todayYmd(), ymdOf(d));
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days > 1 && days <= 6) return DAYS[d.getDay()];
  return fmtDate(d);
}

/** Their next event or meeting in the coming days, if any: { e, label }. */
export function nextMeeting(contactId, days) {
  const now = Date.now();
  const until = now + (days || COLD_DAYS) * 86400000;
  let best = null;
  model.eventsOfContact(contactId).forEach((e) => {
    const t = Date.parse(e.startAt || '');
    if (isNaN(t) || t < now || t > until) return;
    if (!best || t < Date.parse(best.startAt)) best = e;
  });
  return best ? { e: best, label: meetingWord(best.name) + ' ' + whenWord(best.startAt) } : null;
}

/**
 * People whose check-in is overdue or due within two weeks, soonest due
 * first. Snoozed people are left out: you've already decided when.
 */
export function goingCold() {
  return model.people()
    .map((c) => ({ c, d: model.dueInfo(c) }))
    .filter((x) => x.d && !x.d.snoozedUntil && x.d.days <= COLD_DAYS)
    .sort((a, b) => a.d.due.localeCompare(b.d.due) || lastNameKey(a.c).localeCompare(lastNameKey(b.c)))
    .map((x) => Object.assign(x, { last: model.lastCheckIn(x.c.id), next: nextMeeting(x.c.id) }));
}

/** What to show beside someone going cold. tone: late or quiet. */
export function coldStatus(x, long) {
  if (x.next) return { text: x.next.label, tone: 'quiet' };
  const d = x.d;
  if (d.days < 0) return { text: plural(-d.days, 'day') + ' overdue', tone: 'late' };
  if (d.days === 0) return { text: 'Due today', tone: 'late' };
  if (d.days === 1) return { text: 'Due tomorrow', tone: 'quiet' };
  if (d.days <= 6) return { text: 'Due ' + (long ? fmtDay(d.due) : DAYS[ymdToLocalDate(d.due).getDay()]), tone: 'quiet' };
  return { text: 'Due ' + fmtDate(d.due), tone: 'quiet' };
}

/** "Aug 17 · coffee", or '' if you've never been in touch. */
export function lastContactText(x) {
  const i = x.last;
  if (!i) return '';
  return fmtDate(i.occurredAt) + (i.type ? ' · ' + i.type.toLowerCase() : '');
}

/* ------------------------------------------------------------------ tiers */

/** People in each tier, plus anyone without one. f is the People list filter for that tier. */
export function tierCounts() {
  const list = model.people();
  const rows = model.TIERS.map((t) => ({ name: t, n: list.filter((c) => c.tier === t).length, f: t }));
  const none = list.filter((c) => !model.TIERS.includes(c.tier)).length;
  if (none) rows.push({ name: 'No tier', n: none, f: '' });
  return { rows, total: list.length };
}

/* --------------------------------------------------------------- summary */

/** Everything the dashboard shows for one time range. */
export function dashboard(range, desktop) {
  const r = normRange(range);
  const today = todayYmd();
  const per = periods(r, desktop, today).map((p) => Object.assign({ n: 0 }, p));
  const from = per[0].start;
  const types = new Map(TYPE_GROUPS.map(([g]) => [g, 0]));
  let total = 0;
  checkInsFrom(from).forEach(({ i, ymd }) => {
    let k = per.length - 1;
    while (k > 0 && ymd < per[k].start) k--;
    per[k].n++;
    total++;
    const g = typeGroup(i.type);
    types.set(g, types.get(g) + 1);
  });
  const people = model.people();
  const fromMs = ymdToLocalDate(from).getTime();
  const now = Date.now();
  const newPeople = people.filter((c) => {
    const t = Date.parse(c.createdAt || '');
    return !isNaN(t) && t >= fromMs && t <= now;
  }).length;
  const overdue = people.filter((c) => {
    const d = model.dueInfo(c);
    return d && d.days < 0 && !d.snoozedUntil;
  }).length;
  const replies = people.filter((c) => model.replyOwedFor(c.id)).length;
  const label = rangeLabel(r, desktop);
  return {
    range: r,
    label,
    unit: r === 'year' ? 'month' : 'week',
    periods: per,
    max: niceMax(Math.max.apply(null, per.map((p) => p.n))),
    total,
    tiles: [
      { key: 'checkins', label: 'Check-ins, ' + label, value: total },
      { key: 'overdue', label: 'Overdue now', value: overdue },
      { key: 'replies', label: 'Replies owed', value: replies },
      { key: 'new', label: 'New contacts, ' + label, value: newPeople }
    ],
    types: TYPE_GROUPS.map(([g]) => ({ name: g, n: types.get(g) }))
      .filter((t, k) => k < 4 || t.n > 0)
  };
}
