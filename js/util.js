// Skyway app · shared helpers: safe HTML, dates, ids, cadences.

/* ------------------------------------------------------------ safe HTML */
// h`...` escapes every value it's given unless the value came from h`` or raw().
// Arrays are joined. null, undefined and false print nothing.

class Safe {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}

export function raw(s) { return new Safe(String(s)); }

export function esc(v) {
  return String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function piece(v) {
  if (v === null || v === undefined || v === false) return '';
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(piece).join('');
  return esc(v);
}

export function h(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += piece(vals[i]) + strings[i + 1];
  return new Safe(out);
}

/* ---------------------------------------------------------------- ids */

export function randomHex(bytes) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function newId(prefix) { return prefix + '_' + randomHex(8); }

export const ID_RE = /^[a-z]{3}_[A-Za-z0-9]{6,40}$/;

/* --------------------------------------------------------------- dates */
// Times are ISO text in UTC. Days are YYYY-MM-DD in this device's own time zone.

export function nowIso() { return new Date().toISOString(); }

export function pad2(n) { return (n < 10 ? '0' : '') + n; }

export function ymdOf(d) {
  const x = d instanceof Date ? d : new Date(d);
  return x.getFullYear() + '-' + pad2(x.getMonth() + 1) + '-' + pad2(x.getDate());
}

export function todayYmd() { return ymdOf(new Date()); }

export function parseYmd(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
}

export function ymdToLocalDate(ymd) {
  const p = parseYmd(ymd);
  return p ? new Date(p.y, p.m - 1, p.d) : null;
}

function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }

export function addMonths(ymd, n) {
  const p = parseYmd(ymd);
  const total = p.y * 12 + (p.m - 1) + n;
  const y = Math.floor(total / 12);
  const m = total - y * 12 + 1;
  return y + '-' + pad2(m) + '-' + pad2(Math.min(p.d, daysInMonth(y, m)));
}

export function addDays(ymd, n) {
  const p = parseYmd(ymd);
  const d = new Date(Date.UTC(p.y, p.m - 1, p.d) + n * 86400000);
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
}

/** Whole days from a to b (b later is positive). */
export function daysBetween(a, b) {
  const pa = parseYmd(a), pb = parseYmd(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86400000);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LONG_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];

function asDate(v) {
  if (!v) return null;
  if (v instanceof Date) return v;
  const p = parseYmd(v);
  if (p) return new Date(p.y, p.m - 1, p.d);
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

/** "Nov 20", or "Nov 20, 2025" when not this year. */
export function fmtDate(v) {
  const d = asDate(v);
  if (!d) return '';
  const s = MONTHS[d.getMonth()] + ' ' + d.getDate();
  return d.getFullYear() === new Date().getFullYear() ? s : s + ', ' + d.getFullYear();
}

/** "Fri, Nov 27" */
export function fmtDay(v) {
  const d = asDate(v);
  return d ? DAYS[d.getDay()] + ', ' + fmtDate(d) : '';
}

/** "Friday, Nov 20" */
export function fmtLongDay(v) {
  const d = asDate(v);
  return d ? LONG_DAYS[d.getDay()] + ', ' + fmtDate(d) : '';
}

export function fmtHeaderDate(d) {
  return LONG_DAYS[d.getDay()] + ', ' + LONG_MONTHS[d.getMonth()] + ' ' + d.getDate();
}

/** "7:44 PM" */
export function fmtTime(v) {
  const d = asDate(v);
  if (!d) return '';
  let hr = d.getHours();
  const ap = hr < 12 ? 'AM' : 'PM';
  hr = hr % 12 || 12;
  return hr + ':' + pad2(d.getMinutes()) + ' ' + ap;
}

/** "Today, 7:44 PM", "Yesterday, 3:10 PM", "Fri, Nov 20, 5:30 PM" */
export function fmtWhen(v) {
  const d = asDate(v);
  if (!d) return '';
  const ymd = ymdOf(d), t = todayYmd();
  if (ymd === t) return 'Today, ' + fmtTime(d);
  if (ymd === addDays(t, -1)) return 'Yesterday, ' + fmtTime(d);
  if (ymd === addDays(t, 1)) return 'Tomorrow, ' + fmtTime(d);
  return fmtDay(d) + ', ' + fmtTime(d);
}

/** "just now", "4 min ago", "2 hr ago", then a date. */
export function fmtAgo(v) {
  const d = asDate(v);
  if (!d) return 'never';
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 50) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 6 * 3600) return Math.round(s / 3600) + ' hr ago';
  if (ymdOf(d) === todayYmd()) return 'today at ' + fmtTime(d);
  return fmtDate(d);
}

/** Value for <input type="datetime-local"> */
export function toLocalInput(v) {
  const d = asDate(v) || new Date();
  return ymdOf(d) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

export function fromLocalInput(s) {
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

/* ------------------------------------------------------------ cadences */

export function parseCadence(v) {
  const s = String(v === null || v === undefined ? '' : v).trim().toLowerCase();
  if (!s) return null;
  if (s === 'none' || s === 'never' || s === 'off' || s === '0') return { none: true };
  const m = /^(\d{1,3})\s*(d|days?|w|wks?|weeks?|m|mos?|months?|y|yrs?|years?)$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  if (n <= 0) return { none: true };
  return { n, unit: m[2].charAt(0) };
}

export function addCadence(ymd, cad) {
  switch (cad.unit) {
    case 'd': return addDays(ymd, cad.n);
    case 'w': return addDays(ymd, cad.n * 7);
    case 'm': return addMonths(ymd, cad.n);
    case 'y': return addMonths(ymd, cad.n * 12);
  }
  return null;
}

/** "every 3 months", "every 6 weeks", "no reminders" */
export function describeCadence(v) {
  const c = typeof v === 'string' ? parseCadence(v) : v;
  if (!c || c.none) return 'no reminders';
  const unit = { d: 'day', w: 'week', m: 'month', y: 'year' }[c.unit];
  return c.n === 1 ? 'every ' + unit : 'every ' + c.n + ' ' + unit + 's';
}

/** "3 months", "6 weeks" (for "Restarts Maria's 3-month clock") */
export function cadenceSpan(v) {
  const c = typeof v === 'string' ? parseCadence(v) : v;
  if (!c || c.none) return '';
  const unit = { d: 'day', w: 'week', m: 'month', y: 'year' }[c.unit];
  return c.n + '-' + unit;
}

export const CADENCE_CHOICES = [
  ['2w', 'Every 2 weeks'], ['1m', 'Every month'], ['6w', 'Every 6 weeks'], ['2m', 'Every 2 months'],
  ['3m', 'Every 3 months'], ['4m', 'Every 4 months'], ['6m', 'Every 6 months'], ['1y', 'Every year'],
  ['none', 'No reminders']
];

/* --------------------------------------------------------------- names */

export function initials(name) {
  const parts = String(name || '').replace(/[^\p{L}\p{N}\s'-]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const first = parts[0].charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
  return (first + last).toUpperCase();
}

export function firstName(name) {
  return String(name || '').trim().split(/\s+/)[0] || '';
}

/** "Maria Ortega" becomes "Ortega, Maria". Suffixes like Jr. stay at the end. Same rule as the brain. */
export function defaultSortName(name) {
  name = String(name || '').replace(/\s+/g, ' ').trim();
  if (name.indexOf(',') >= 0) return name;
  const parts = name.split(' ');
  if (parts.length < 2) return name;
  const suffix = /^(jr\.?|sr\.?|ii|iii|iv|esq\.?|ph\.?d\.?|j\.?d\.?|m\.?d\.?)$/i;
  let last = parts.length - 1;
  while (last > 0 && suffix.test(parts[last])) last--;
  if (last === 0) return name;
  const tail = parts.slice(last + 1).join(' ');
  return parts[last] + ', ' + parts.slice(0, last).join(' ') + (tail ? ' ' + tail : '');
}

export function lastNameKey(c) {
  const s = String(c.sortName || '').trim();
  return (s || defaultSortName(c.name)).toLowerCase();
}

export function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

/** "a", "a and b", "a, b and c". */
export function andList(items) {
  const list = items.filter(Boolean);
  if (list.length < 2) return list.join('');
  return list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
}

/** Where Skyway read something, in your words: Outlook mail is your St. Thomas mail. */
export function sourceLabel(source) {
  if (source === 'Outlook') return 'St. Thomas';
  if (source === 'Calendar') return 'your calendar';
  return source || '';
}

/**
 * A saved email copy's path for the desktop: paste it into Windows' Run box
 * (Windows key + R) or File Explorer's address bar to open the email.
 */
export function oneDrivePath(rel) {
  return '%OneDriveConsumer%\\' + String(rel || '').replace(/\//g, '\\').replace(/^\\+/, '');
}

/* ---------------------------------------------------------------- misc */

export function debounce(fn, ms) {
  let t = null;
  const d = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  d.flush = (...args) => { clearTimeout(t); fn(...args); };
  return d;
}

export function splitList(s) {
  return String(s || '').split(/[;,\n]/).map((x) => x.trim()).filter(Boolean);
}

export function normalizeEmail(s) { return String(s || '').trim().toLowerCase(); }

export function validEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || '').trim()); }

/**
 * One spelling per mailbox, the way the brain matches addresses: lower case,
 * no "+tag", and for Gmail no dots (j.doe@gmail.com is jdoe@googlemail.com).
 */
export function mailboxKey(s) {
  const e = String(s || '').trim().toLowerCase().replace(/^mailto:/, '').replace(/^<|>$/g, '');
  const at = e.lastIndexOf('@');
  if (at < 1 || at === e.length - 1 || /\s/.test(e)) return '';
  let local = e.slice(0, at).replace(/\+.*$/, '');
  let domain = e.slice(at + 1);
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') local = local.replace(/\./g, '');
  return local ? local + '@' + domain : '';
}

export function emailDomain(s) {
  const e = String(s || '').trim().toLowerCase();
  return e.includes('@') ? e.slice(e.lastIndexOf('@') + 1) : e.replace(/^@/, '');
}

/** Domains shared by millions of people. Ignoring one of these would hide real people, so the app never offers it. */
export const SHARED_MAIL_DOMAINS = ['gmail.com', 'googlemail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'live.com',
  'msn.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'comcast.net', 'stthomas.edu',
  'umn.edu', 'wisc.edu'];

export function matchesQuery(fields, q) {
  if (!q) return true;
  const list = fields.filter(Boolean);
  const hay = list.join(' \u0001 ').toLowerCase();
  let digits = null;
  return q.toLowerCase().split(/\s+/).map((w) => w.replace(/^[,;]+|[,;]+$/g, '')).filter(Boolean).every((w) => {
    if (hay.includes(w)) return true;
    // A phone number typed any way finds it written any other way.
    const d = w.replace(/\D/g, '');
    if (d.length < 3 || /[^\d\s().+-]/.test(w)) return false;
    if (digits === null) digits = list.map((f) => String(f).replace(/\D/g, '')).join('|');
    return digits.includes(d);
  });
}

/* ------------------------------------------------------- people's names */
// Email and calendars write names many ways: "Okafor, Maria", "Okafor, A.,
// Maria", "OKAFOR, MARIA (Student)", "Dr. Maria Okafor, Esq.". Skyway keeps
// one: Maria A. Okafor. Same rule as the brain (Gmail.gs personName_);
// tests/names.json holds the cases both must pass.

const NAME_SUFFIX_RE = /^(jr|sr|ii|iii|iv|v|vi)\.?$/i;
const NAME_CRED_RE = /^(esq|j\.?\s?d|ph\.?\s?d|m\.?\s?d|mba|cpa|ll\.?\s?m|m\.?s\.?w|r\.?n|p\.?e|m\.?p\.?p|m\.?p\.?a)\.?$/i;
const NAME_HONORIFIC_RE = /^(mr|mrs|ms|mx|dr|prof|professor|hon)\.?$/i;
/** Names of firms, offices and groups, which keep their own order and capitals. */
const NAME_ORG_RE = /(&|\b(llp|llc|pllc|p\.a|inc|corp|ltd|associates|group|firm|partners|university|college|school|county|department|dept|office|center|centre|foundation|association|committee|council|clinic|society|institute|services|union|agency|company|co)\b|\d)/i;
const NAME_PARTICLES = ['van', 'von', 'der', 'den', 'de', 'del', 'della', 'di', 'da', 'du', 'la', 'le', 'dos', 'das'];
const NAME_ROLE_WORDS = ['office', 'offices', 'service', 'services', 'admission', 'admissions', 'admin', 'info', 'help',
  'support', 'team', 'desk', 'hr', 'career', 'careers', 'school', 'law', 'library', 'registrar', 'dean', 'alumni', 'events',
  'news', 'mail', 'contact', 'hello', 'reply', 'noreply', 'notifications', 'billing', 'accounts', 'student', 'students', 'center'];

/**
 * A person's name the way Skyway keeps it. From email (typed false) it also
 * drops tags like "(Student)", "via LinkedIn", titles and degrees, and falls
 * back to an address like maria.okafor@… when there's no name. Typed names
 * (typed true) only get their order and capitals fixed.
 */
export function personName(raw, email, typed) {
  let s = String(raw === null || raw === undefined ? '' : raw).replace(/[\u0000-\u001F]/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^["'\u201C\u2018]+|["'\u201D\u2019]+$/g, '').trim();
  if (!typed) {
    if (s.indexOf('@') >= 0) s = '';
    s = s.replace(/\s+via\s+.+$/i, '');
    s = s.replace(/\s*[([][^)\]]*[)\]]\s*/g, ' ').replace(/\s+/g, ' ').trim();
    s = s.replace(/\s+[|\u2013\u2014-]\s+.*$/, '').trim();
    if (!s) s = nameFromAddress(email);
  }
  if (!s) return '';
  if (NAME_ORG_RE.test(s)) return s;
  let tail = '';
  if (typed) {
    const paren = /\s*(\([^()]*\))\s*$/.exec(s);
    if (paren) {
      tail = ' ' + paren[1];
      s = s.slice(0, paren.index).trim();
    }
  }
  const parts = s.split(',').map((p) => p.trim()).filter(Boolean);
  const core = [], suffixes = [], creds = [];
  parts.forEach((p, i) => {
    if (i > 0 && NAME_SUFFIX_RE.test(p)) suffixes.push(p);
    else if (i > 0 && NAME_CRED_RE.test(p)) creds.push(p);
    else core.push(p);
  });
  let ordered;
  if (core.length === 1) ordered = core[0];
  else if (core.length === 2) ordered = core[1] + ' ' + core[0];
  else if (core.length === 3 && /^([A-Za-z]\.?\s?)+$/.test(core[1])) {
    ordered = core[2] + ' ' + core[1].replace(/([A-Za-z])\.?/g, '$1.').replace(/\s+/g, '') + ' ' + core[0];
  } else ordered = core.slice(1).concat([core[0]]).join(' ');
  const words = ordered.split(' ').filter(Boolean);
  if (!typed) {
    while (words.length > 1 && NAME_HONORIFIC_RE.test(words[0])) words.shift();
    while (words.length > 1 && /^esq\.?$/i.test(words[words.length - 1])) words.pop();
  }
  const main = [];
  let ends = [];
  words.forEach((w, i) => {
    if (i > 0 && NAME_SUFFIX_RE.test(w)) ends.push(w);
    else main.push(w);
  });
  ends = ends.concat(suffixes).map(nameSuffix);
  let out = main.concat(ends).join(' ');
  const letters = out.replace(/[^A-Za-z\u00C0-\u024F]/g, '');
  if (letters && (letters === letters.toUpperCase() || letters === letters.toLowerCase())) out = titleCaseName(out);
  if (typed && creds.length) out += ', ' + creds.join(', ');
  return (out + tail).trim();
}

function nameSuffix(w) {
  const l = String(w).replace(/\./g, '').toLowerCase();
  if (l === 'jr') return 'Jr.';
  if (l === 'sr') return 'Sr.';
  return l.toUpperCase();
}

/** "MCDONALD, KATE" reads as Kate McDonald; "DE LA CRUZ" as de la Cruz after a first name. */
function titleCaseName(s) {
  return String(s).split(' ').map((w, i) => {
    const lower = w.toLowerCase();
    if (NAME_SUFFIX_RE.test(lower)) return nameSuffix(lower);
    if (i > 0 && NAME_PARTICLES.includes(lower)) return lower;
    const t = lower.replace(/(^|[-'\u2019])([^-'\u2019])/g, (m, a, b) => a + b.toUpperCase());
    return t.replace(/^Mc([a-z])/, (m, b) => 'Mc' + b.toUpperCase());
  }).join(' ');
}

/** maria.okafor@… and maria_a_okafor@… read as names; jdoe@ and office.services@ don't. */
function nameFromAddress(email) {
  const local = String(email || '').split('@')[0].toLowerCase().replace(/\+.*$/, '');
  if (!local || /[^a-z._-]/.test(local)) return '';
  const bits = local.split(/[._-]+/).filter(Boolean);
  if (bits.length < 2 || bits.length > 3) return '';
  if (bits[0].length < 2 || bits[bits.length - 1].length < 2) return '';
  if (bits.length === 3 && bits[1].length > 1) return '';
  if (bits.some((b) => NAME_ROLE_WORDS.includes(b))) return '';
  return bits.map((b) => (b.length === 1 ? b.toUpperCase() + '.' : titleCaseName(b))).join(' ');
}

/* --------------------------------------------------------- phone numbers */
// However a number is typed (612-555-1234, 6125551234, (612) 555-1234,
// +1 612 555 1234, 612.555.1234 x12), Skyway shows it one way:
// (612) 555-1234 ext. 12. Numbers from other countries keep their own
// spacing after the +. Text that isn't a number stays as written. Same rule
// as the brain (Reminders.gs formatPhone_).

/** { shown, tel } for a phone number, or null when the text isn't one. */
export function splitPhone(raw) {
  const s = String(raw === null || raw === undefined ? '' : raw).replace(/\s+/g, ' ').trim();
  if (!s) return null;
  let ext = '';
  let main = s;
  const m = /\s*(?:[,;#]|x\.?|ext\.?|extension)\s*(\d{1,6})\s*$/i.exec(s);
  if (m) {
    ext = m[1];
    main = s.slice(0, m.index).trim();
  }
  if (/[A-Za-z]/.test(main)) return null;
  const plus = main.charAt(0) === '+';
  const digits = main.replace(/\(0\)/g, '').replace(/\D/g, '');
  let us = '';
  if (!plus && digits.length === 10) us = digits;
  else if (digits.length === 11 && digits.charAt(0) === '1') us = digits.slice(1);
  const extShown = ext ? ' ext. ' + ext : '';
  const extTel = ext ? ',' + ext : '';
  if (us) return { shown: '(' + us.slice(0, 3) + ') ' + us.slice(3, 6) + '-' + us.slice(6) + extShown, tel: '+1' + us + extTel };
  if (!plus && digits.length === 7) return { shown: digits.slice(0, 3) + '-' + digits.slice(3) + extShown, tel: digits + extTel };
  if (plus && digits.length >= 7 && digits.length <= 15) return { shown: main + extShown, tel: '+' + digits + extTel };
  return null;
}

/** A phone number shown the one way Skyway writes it; anything else as typed. */
export function formatPhone(raw) {
  const s = String(raw === null || raw === undefined ? '' : raw).replace(/\s+/g, ' ').trim();
  const p = splitPhone(s);
  return p ? p.shown : s;
}

/** The tel: link for a phone number, or '' when it isn't one. */
export function phoneHref(raw) {
  const p = splitPhone(raw);
  return p && p.tel ? 'tel:' + p.tel : '';
}

/**
 * A link that is safe to put in an href: web, mail, phone and OneNote
 * addresses only. A bare address like linkedin.com/in/x gets https:// added.
 * Anything else (a javascript: link typed into the Sheet, say) gives ''.
 */
export function safeUrl(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  if (/^(https?:|mailto:|tel:|onenote:)/i.test(s)) return /\s/.test(s) && !/^onenote:/i.test(s) ? '' : s;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return '';
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(s)) return 'https://' + s;
  return '';
}

/** "Mar 14" or "Mar 14, 1990" from MM-DD or YYYY-MM-DD. */
export function fmtBirthday(v) {
  const s = String(v || '').trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return MONTHS[+m[2] - 1] ? MONTHS[+m[2] - 1] + ' ' + (+m[3]) + ', ' + m[1] : s;
  m = /^(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return MONTHS[+m[1] - 1] ? MONTHS[+m[1] - 1] + ' ' + (+m[2]) : s;
  return s;
}
