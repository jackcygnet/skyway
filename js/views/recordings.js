// Skyway app · meeting recordings (step 9): the review queue's Recordings
// section, the screen where you say which meeting it was and who spoke, the
// transcript, and the recordings settings. Your desktop transcribes; the
// brain keeps the transcript on its Transcripts tab; the app asks for one
// when you open it.

import * as store from '../store.js';
import * as sync from '../sync.js';
import * as model from '../model.js';
import { ui, toast, ask } from '../main.js';
import { h, fmtDate, fmtDay, fmtTime, plural, firstName, matchesQuery, ymdOf, todayYmd, oneDrivePath } from '../util.js';
import { icon } from '../icons.js';
import { avatar, subHead, topHead, empty, chip, pickerBox, updatePicker, pickerEnter } from './parts.js';
import { claudeAvailable, transcriptClaudeBlock, claudeActs } from './claude.js';

/** Recording screens show once the brain has step 9. */
export function recordingsAvailable() { return sync.brainAtLeast('1.7.0'); }

function when(iso) {
  if (!iso) return '';
  return ymdOf(new Date(iso)) === todayYmd() ? 'Today · ' + fmtTime(iso) : fmtDay(iso) + ' · ' + fmtTime(iso);
}

/** "47 min", or "under a minute" */
function lengthWords(secs) {
  const m = Math.round((Number(secs) || 0) / 60);
  if (!m) return Number(secs) > 0 ? 'under a minute' : '';
  return m < 60 ? m + ' min' : Math.floor(m / 60) + ' hr ' + (m % 60 ? (m % 60) + ' min' : '');
}

/** "2:04 to 2:51 PM" */
function spanWords(r) {
  const start = Date.parse(r.recordedAt || '');
  if (isNaN(start)) return '';
  const end = start + (Number(r.durationSec) || 0) * 1000;
  const a = fmtTime(start), b = fmtTime(end);
  return a.slice(-2) === b.slice(-2) ? a.slice(0, -3) + ' to ' + b : a + ' to ' + b;
}

/** "0:12", "1:02:05" */
function stamp(secs) {
  const s = Math.floor(Number(secs) || 0);
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  const p = (n) => (n < 10 ? '0' : '') + n;
  return hh ? hh + ':' + p(mm) + ':' + p(ss) : mm + ':' + p(ss);
}

function pathWords(rel) {
  return 'OneDrive › ' + String(rel || '').replace(/\\/g, '/').split('/').filter(Boolean).join(' › ');
}

function percent(share) {
  const p = Math.round((Number(share) || 0) * 100);
  return p < 1 ? 'under 1%' : p + '%';
}

/* ------------------------------------------------------ review queue */

function desktopWords() {
  const d = model.recDesktop();
  if (!d.everSeen) return 'Waiting for your desktop, which isn’t set up for recordings yet (step 9 of the setup guide).';
  if (!d.online) return 'Waiting for your desktop, which was last seen ' + fmtDate(d.seenAt) + ' at ' + fmtTime(d.seenAt) + '.';
  if (!d.ready) return d.problem || 'Waiting for your desktop.';
  return 'Waiting for your desktop. It looks every 5 minutes.';
}

function etaWords(r) {
  const eta = Date.parse(r.etaAt || '');
  if (isNaN(eta)) return '';
  const m = Math.round((eta - Date.now()) / 60000);
  if (m <= 1) return 'about a minute left';
  return 'about ' + m + ' min left';
}

/** One recording in the review queue's Recordings section. */
export function recordingCard(r) {
  const st = model.recStatusOf(r);
  const voices = Number(r.voices) || 0;
  const meta = [lengthWords(r.durationSec), voices ? plural(voices, 'voice') : ''].filter(Boolean).join(' · ');
  const ev = r.suggestedEventId ? model.getLive('Events', r.suggestedEventId) : null;
  let body = '';
  if (st === 'Ready') {
    body = h`${ev ? h`<p class="rec-guess">${icon('calendar', 16)}<span>Looks like <b>${ev.name}</b>, ${model.eventTime(ev)}</span></p>` : ''}
      <div class="row-actions wrap"><a class="btn small" href="#/recording/${r.id}">Check speakers and save</a></div>`;
  } else if (st === 'Transcribing') {
    const pct = Math.max(2, Math.min(99, Number(r.progress) || 0));
    const eta = etaWords(r);
    body = h`<progress class="rec-progress" max="100" value="${pct}" aria-label="Transcribing">${pct}%</progress>
      <p class="muted small">Transcribing on your desktop${eta ? ' · ' + eta : ''}</p>`;
  } else if (st === 'Waiting') {
    body = h`<p class="muted small">${desktopWords()}</p>`;
  } else if (st === 'Failed') {
    body = h`<p class="rec-error">${icon('alert', 16)}<span>${r.error || 'Your desktop couldn’t transcribe this recording.'}</span></p>
      <div class="row-actions wrap">
        <button class="btn small" data-act="rec-retry" data-id="${r.id}">Try again</button>
        <button class="btn small ghost" data-act="rec-discard" data-id="${r.id}">Discard</button>
      </div>`;
  }
  return h`<article class="card qcard rec-card">
    <div class="qhead"><span class="avatar rec-icon" aria-hidden="true">${icon('mic', 18)}</span>
      <span class="main"><b>${when(r.recordedAt || r.createdAt)}</b><small>${[meta, r.fileName].filter(Boolean).join(' · ')}</small></span></div>
    ${body}
  </article>`;
}

/** The buttons on recording cards, for every screen that shows them. */
export const recordingActs = {
  async 'rec-retry'(el) {
    try {
      await sync.recRetry(el.dataset.id);
      toast('Your desktop tries again at its next look, within 5 minutes.');
    } catch (err) {
      if (err.code === 'offline') throw new Error('You’re offline. Try again when you’re connected.');
      throw err;
    }
  },
  async 'rec-discard'(el) {
    const ok = await ask({ title: 'Discard this recording?', body: 'Its transcript is deleted from Skyway. The audio stays in OneDrive, where you can delete it yourself.', ok: 'Discard', danger: true });
    if (!ok) return;
    try {
      await sync.recDiscard(el.dataset.id);
    } catch (err) {
      if (err.code === 'offline') throw new Error('You’re offline. Discard it when you’re connected.');
      throw err;
    }
    toast('Discarded.');
    if (/^#\/recording\//.test(location.hash)) ui.back('#/review');
  }
};

/* -------------------------------------- which meeting, who spoke */

const draft = { id: '', eventId: '', extra: [], labels: {}, picking: '', busy: false, showLines: false, guessed: '' };

/** Calendar events near when the recording started: the best guess first. */
function nearbyEvents(r) {
  const at = Date.parse(r.recordedAt || '');
  const out = [];
  const guess = r.suggestedEventId ? model.getLive('Events', r.suggestedEventId) : null;
  if (guess) out.push(guess);
  if (!isNaN(at)) {
    model.live('Events').filter((e) => {
      const t = Date.parse(e.startAt || '');
      return !isNaN(t) && Math.abs(t - at) < 3 * 3600000 && !model.isAllDay(e) && (!guess || e.id !== guess.id);
    }).sort((a, b) => Math.abs(Date.parse(a.startAt) - at) - Math.abs(Date.parse(b.startAt) - at))
      .slice(0, 4).forEach((e) => out.push(e));
  }
  return out;
}

/** Everyone the recording could be with: the meeting's people, anyone you added, and anyone you named. */
function candidates() {
  const ids = [];
  const add = (id) => { if (id && !ids.includes(id) && model.getLive('Contacts', id)) ids.push(id); };
  if (draft.eventId) model.eventPeople(draft.eventId).forEach((c) => add(c.id));
  draft.extra.forEach(add);
  Object.values(draft.labels).forEach((v) => { if (v && v !== 'me' && v !== 'other') add(v); });
  return ids.map((id) => model.getLive('Contacts', id));
}

/** Who it's saved to: everyone in candidates(). */
function chosenPeople() { return candidates(); }

/**
 * First guesses: the voice your desktop knows is you; with you found and one
 * person on the meeting, the other main voice is them; a voice with only a
 * few lines is someone else. The rest wait for you.
 */
function guessLabels(r) {
  const speakers = model.recSpeakers(r);
  const labels = {};
  const you = speakers.find((s) => s.you);
  if (you) labels[you.label] = 'me';
  const people = draft.eventId ? model.eventPeople(draft.eventId) : [];
  let guessed = '';
  if (you && people.length === 1) {
    const main = speakers.filter((s) => !s.you && Number(s.share) >= 0.05).sort((a, b) => b.share - a.share)[0];
    if (main) { labels[main.label] = people[0].id; guessed = main.label; }
  }
  speakers.forEach((s) => { if (!labels[s.label] && Number(s.share) < 0.05) labels[s.label] = 'other'; });
  return { labels, guessed };
}

function loadDraft(r) {
  if (draft.id === r.id) return;
  const saved = model.recStatusOf(r) === 'Saved';
  const guessEvent = r.suggestedEventId && model.getLive('Events', r.suggestedEventId) ? r.suggestedEventId : '';
  Object.assign(draft, { id: r.id, eventId: saved ? (r.eventId || '') : guessEvent, extra: saved ? (r.contactIds || []).slice() : [],
    labels: {}, picking: '', busy: false, showLines: false, guessed: '' });
  if (saved) {
    draft.labels = Object.assign({}, model.recLabels(r));
  } else {
    const g = guessLabels(r);
    draft.labels = g.labels;
    draft.guessed = g.guessed;
  }
}

function speakerCard(r, s, people, saved) {
  const v = draft.labels[s.label] || '';
  const minor = Number(s.share) < 0.05;
  const ids = people.map((c) => c.id);
  const picked = v && v !== 'me' && v !== 'other' && !ids.includes(v) ? model.getLive('Contacts', v) : null;
  return h`<div class="card spk-card" data-label="${s.label}">
    <p class="spk-head">${s.label} · ${percent(s.share)} of the talking</p>
    ${s.quote ? h`<p class="spk-quote">“${s.quote}”</p>` : ''}
    <label class="field spk-field"><span>${s.label} is</span>
      <select data-spk="${s.label}" aria-label="Who ${s.label} is">
        ${v ? '' : h`<option value="" selected>Choose…</option>`}
        <option value="me" ${v === 'me' ? 'selected' : ''}>You</option>
        ${people.map((c) => h`<option value="${c.id}" ${v === c.id ? 'selected' : ''}>${c.name}</option>`)}
        ${picked ? h`<option value="${picked.id}" selected>${picked.name}</option>` : ''}
        <option value="other" ${v === 'other' ? 'selected' : ''}>Someone else</option>
        <option value="pick">Pick a contact…</option>
      </select></label>
    ${draft.picking === s.label ? h`<div class="spk-pick">${pickerBox('spk-pick', 'Search your contacts', { autofocus: true })}
      <button type="button" class="ext" data-act="pick-cancel">Cancel</button></div>` : ''}
    <div class="spk-chips">
      ${s.you ? chip('Matches your voice', 'soon') : ''}
      ${!saved && draft.guessed === s.label && people[0] && v === people[0].id ? chip('The other person in the meeting', 'quiet') : ''}
      ${minor ? chip('Only a few lines', 'quiet') : ''}
    </div>
  </div>`;
}

function linesPreview(r) {
  if (!draft.showLines) return '';
  const lines = sync.recTranscriptHere(r.id);
  if (!lines) return h`<p class="muted small"><span class="spinner small" aria-hidden="true"></span> Getting the transcript…</p>`;
  const labels = draft.labels;
  return h`<div class="tx-lines preview">${lines.slice(0, 40).map((l) => lineHtml(l, labels))}
    ${lines.length > 40 ? h`<p class="muted small">The first 40 of ${lines.length} lines. You can read them all once it’s saved.</p>` : ''}</div>`;
}

function saveLabel(people) {
  if (!people.length) return 'Save';
  if (people.length === 1) return 'Save to ' + (firstName(people[0].name) || people[0].name) + '’s history';
  return 'Save to ' + people.length + ' people’s histories';
}

function newRecording(r) {
  const speakers = model.recSpeakers(r);
  const events = nearbyEvents(r);
  const people = candidates();
  const chosen = chosenPeople();
  const canSave = chosen.length > 0 && !draft.busy;
  const extraOnly = draft.extra.map((id) => model.getLive('Contacts', id)).filter(Boolean);
  return h`
    <div class="card rec-top">
      <span class="avatar rec-icon" aria-hidden="true">${icon('mic', 20)}</span>
      <div class="main"><b>${fmtDay(r.recordedAt)} · ${spanWords(r)}</b>
        <small>${[lengthWords(r.durationSec), 'transcribed on your desktop'].filter(Boolean).join(' · ')}</small></div>
      <button type="button" class="ext" data-act="rec-lines" aria-expanded="${draft.showLines}">${draft.showLines ? 'Hide' : 'Read it'}</button>
    </div>
    ${linesPreview(r)}
    <fieldset class="rec-meetings">
      <legend>Which meeting?</legend>
      ${events.map((e, n) => h`<label class="choice ${draft.eventId === e.id ? 'on' : ''}">
        <input type="radio" name="rec-event" value="${e.id}" ${draft.eventId === e.id ? 'checked' : ''}>
        <span class="main"><b>${e.name}</b><small>${model.eventTime(e)}${e.source === 'Calendar' ? ' · from your calendar' : ''}${n === 0 && e.id === r.suggestedEventId ? ' · best match' : ''}</small></span></label>`)}
      <label class="choice ${draft.eventId ? '' : 'on'}">
        <input type="radio" name="rec-event" value="" ${draft.eventId ? '' : 'checked'}>
        <span class="main"><b>${events.length ? 'Someone or something else' : 'Choose who it was with'}</b><small>Search your people</small></span></label>
    </fieldset>
    ${draft.eventId ? '' : h`<section class="block">
      <h2 class="group-label">Who was it with?</h2>
      ${extraOnly.length ? h`<div class="chips">${extraOnly.map((c) => h`<span class="person-chip">${avatar(c, 'sm')}${c.name}
        <button type="button" class="iconbtn tiny" data-act="rec-unadd" data-id="${c.id}" aria-label="Remove ${c.name}">${icon('x', 14)}</button></span>`)}</div>` : ''}
      ${pickerBox('rec-with', extraOnly.length ? 'Add someone else' : 'Search your contacts')}
    </section>`}
    <section class="block">
      <div class="block-head stacked"><h2>Who’s speaking?</h2>
        <p class="muted small">A line from each voice, to help you tell them apart.</p></div>
      <div class="stack tight">${speakers.map((s) => speakerCard(r, s, people, false))}</div>
    </section>
    <div class="stack tight rec-actions">
      <button type="button" class="btn block big" data-act="rec-save" ${canSave ? '' : 'disabled'}>${draft.busy ? 'Saving…' : saveLabel(chosen)}</button>
      ${claudeAvailable() ? h`<button type="button" class="btn block secondary" data-act="rec-save" data-summarize="1" ${canSave ? '' : 'disabled'}>${icon('sparkle', 18)}Save and summarize with Claude</button>` : ''}
      ${chosen.length ? '' : h`<p class="muted small center">Choose the meeting, or who it was with, to save it.</p>`}
      <button type="button" class="btn ghost" data-act="rec-discard" data-id="${r.id}">Discard this recording</button>
      <p class="fineprint">The transcript stays in Skyway, and your desktop puts a copy with everyone’s names in OneDrive › Skyway › Transcripts. The audio stays where it is in OneDrive.</p>
    </div>`;
}

function renameSpeakers(r) {
  const speakers = model.recSpeakers(r);
  const people = candidates();
  return h`
    <p class="muted">Fix who said what. The transcript and its copy in OneDrive get the new names.</p>
    <div class="stack tight">${speakers.map((s) => speakerCard(r, s, people, true))}</div>
    <div class="stack tight rec-actions">
      <button type="button" class="btn block big" data-act="rec-names" ${draft.busy ? 'disabled' : ''}>${draft.busy ? 'Saving…' : 'Save names'}</button>
    </div>`;
}

export const recordingView = {
  id: 'recording', navKey: 'review', live: true,
  get chrome() { return ui.desktop() ? 'tabs' : 'sub'; },
  title(route) {
    const r = model.getLive('Recordings', route.parts[1]);
    return r && model.recStatusOf(r) === 'Saved' ? 'Rename speakers' : 'New recording';
  },
  render(route) {
    const r = model.getLive('Recordings', route.parts[1]);
    const desktop = ui.desktop();
    const head = (title, back) => (desktop ? topHead({ title }) : subHead({ title, back }));
    if (!r) {
      return h`<div class="page narrow">${head('New recording', '#/review')}
        ${empty('This recording isn’t here anymore', 'It may have been discarded.', h`<a class="btn secondary" href="#/review">Back to the review queue</a>`)}</div>`;
    }
    const st = model.recStatusOf(r);
    if (st === 'Saved') {
      loadDraft(r);
      return h`<div class="page narrow">${head('Rename speakers', '#/transcript/' + r.id)}${renameSpeakers(r)}</div>`;
    }
    if (st !== 'Ready') {
      return h`<div class="page narrow">${head('New recording', '#/review')}
        <div class="stack">${recordingCard(r)}</div></div>`;
    }
    loadDraft(r);
    return h`<div class="page narrow rec-page">${head('New recording', '#/review')}${newRecording(r)}</div>`;
  },
  mount(el, route) {
    const r = model.getLive('Recordings', route.parts[1]);
    if (r && draft.showLines && !sync.recTranscriptHere(r.id)) loadLines(r.id);
  },
  change(el) {
    if (el.name === 'rec-event') {
      draft.eventId = el.value;
      const r = model.getLive('Recordings', draft.id);
      if (r && model.recStatusOf(r) !== 'Saved') {
        // A different meeting means different people: guess again, keeping what you chose yourself.
        const mine = Object.assign({}, draft.labels);
        const g = guessLabels(r);
        Object.keys(g.labels).forEach((k) => { if (!mine[k]) mine[k] = g.labels[k]; });
        draft.labels = mine;
        draft.guessed = g.guessed;
      }
      ui.render();
      return;
    }
    const spk = el.dataset.spk;
    if (spk) {
      if (el.value === 'pick') {
        draft.picking = spk;
      } else {
        draft.labels[spk] = el.value;
        draft.picking = '';
      }
      ui.render();
    }
  },
  input(el) {
    if (el.dataset.picker === 'rec-with') {
      updatePicker(el, { exclude: new Set(draft.extra) });
    } else if (el.dataset.picker === 'spk-pick') {
      updatePicker(el, {});
    }
  },
  keydown(el, ev) { pickerEnter(el, ev); },
  // claude.js and this file import each other, so the buttons are put together when first used.
  get act() { return recordingScreenActs(); }
};

let screenActs = null;
function recordingScreenActs() {
  if (screenActs) return screenActs;
  screenActs = Object.assign({}, recordingActs, claudeActs, {
    pick(el) {
      const id = el.dataset.id;
      if (el.dataset.picker === 'rec-with') {
        if (!draft.extra.includes(id)) draft.extra.push(id);
      } else if (el.dataset.picker === 'spk-pick' && draft.picking) {
        draft.labels[draft.picking] = id;
        if (!draft.extra.includes(id)) draft.extra.push(id);
        draft.picking = '';
      }
      ui.render();
    },
    'pick-cancel'() {
      draft.picking = '';
      ui.render();
    },
    'rec-unadd'(el) {
      draft.extra = draft.extra.filter((x) => x !== el.dataset.id);
      Object.keys(draft.labels).forEach((k) => { if (draft.labels[k] === el.dataset.id) delete draft.labels[k]; });
      ui.render();
    },
    'rec-lines'() {
      draft.showLines = !draft.showLines;
      ui.render();
      if (draft.showLines && !sync.recTranscriptHere(draft.id)) loadLines(draft.id);
    },
    async 'rec-save'(el, ev, route) {
      const r = model.getLive('Recordings', route.parts[1]);
      if (!r || draft.busy) return;
      const people = chosenPeople();
      if (!people.length) return;
      const labels = {};
      Object.keys(draft.labels).forEach((k) => { if (draft.labels[k]) labels[k] = draft.labels[k]; });
      const summarize = el.dataset.summarize === '1';
      draft.busy = true;
      ui.render();
      let res;
      try {
        if (store.pendingCount()) await sync.syncNow();
        res = await sync.recSave({ id: r.id, eventId: draft.eventId, contactIds: people.map((c) => c.id), labels, summarize });
      } catch (err) {
        draft.busy = false;
        ui.render();
        if (err.code === 'offline') throw new Error('You’re offline. Save it when you’re connected.');
        throw err;
      }
      draft.busy = false;
      draft.id = '';
      const who = people.length === 1 ? (firstName(people[0].name) || people[0].name) + '’s history' : people.length + ' people’s histories';
      if (summarize && res.claudeError) toast('Saved to ' + who + '. Claude wasn’t asked: ' + res.claudeError, { warn: true, ms: 8000 });
      else if (summarize) toast('Saved to ' + who + '. Claude’s summary comes back for you to review.', { ms: 5000 });
      else toast('Saved to ' + who + '.');
      ui.replace('#/transcript/' + r.id);
    },
    async 'rec-names'(el, ev, route) {
      const r = model.getLive('Recordings', route.parts[1]);
      if (!r || draft.busy) return;
      const labels = {};
      Object.keys(draft.labels).forEach((k) => { if (draft.labels[k]) labels[k] = draft.labels[k]; });
      draft.busy = true;
      ui.render();
      try {
        await sync.recLabels(r.id, labels);
      } catch (err) {
        if (err.code === 'offline') throw new Error('You’re offline. Save the names when you’re connected.');
        throw err;
      } finally {
        draft.busy = false;
      }
      draft.id = '';
      tx.q = '';   // back on the transcript, every line shows, with the new names
      toast('Saved. Your desktop updates the copy in OneDrive within 5 minutes.');
      ui.backTo('#/transcript/' + r.id);
    }
  });
  return screenActs;
}

function loadLines(id) {
  sync.recTranscript(id).then(() => ui.render()).catch((err) => {
    toast(err.code === 'offline' ? 'You’re offline. The transcript loads when you’re connected.' : err.message, { warn: true });
  });
}

/* ------------------------------------------------------- transcript */

const COLORS = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'];
const tx = { id: '', q: '', all: false };

function colorFor(label, labels) {
  if ((labels || {})[label] === 'me') return 'you';
  const n = Math.max(0, parseInt(String(label).replace(/\D/g, ''), 10) - 1 || 0);
  return COLORS[n % COLORS.length];
}

function lineHtml(l, labels) {
  return h`<div class="tx-line ${colorFor(l[1], labels)}">
    <p class="tx-who"><b>${model.speakerName(l[1], labels)}</b><small>${stamp(l[0])}</small></p>
    <p class="tx-text">${l[2]}</p>
  </div>`;
}

function txLines(r) {
  const lines = sync.recTranscriptHere(r.id);
  if (!lines) return h`<p class="muted small tx-loading"><span class="spinner small" aria-hidden="true"></span> Getting the transcript…</p>`;
  const labels = model.recLabels(r);
  const shown = tx.q ? lines.filter((l) => matchesQuery([l[2], model.speakerName(l[1], labels)], tx.q)) : lines;
  const cut = tx.all || tx.q ? shown : shown.slice(0, 80);
  return h`${tx.q ? h`<p class="muted small">${plural(shown.length, 'line')} with “${tx.q}”</p>` : ''}
    <div class="tx-lines">${cut.map((l) => lineHtml(l, labels))}</div>
    ${cut.length < shown.length ? h`<button type="button" class="btn secondary block" data-act="tx-all">Show all ${shown.length} lines</button>` : ''}`;
}

function filesCard(r) {
  const row = (label, rel, what) => h`<div class="setrow"><span class="main"><b>${label}</b><small>${pathWords(rel)}</small></span>
    <button type="button" class="ext" data-act="copy-file" data-path="${rel}" data-what="${what}">${icon('copy', 14)}Copy path</button></div>`;
  return h`<section class="card">
    <div class="card-head"><h2>Files</h2></div>
    ${r.filePath ? row('Audio', r.filePath, 'audio') : ''}
    ${r.textPath ? row('Text copy', r.textPath, 'text') : h`<p class="card-body muted small">Your desktop puts a text copy in OneDrive › Skyway › Transcripts within 5 minutes of saving.</p>`}
  </section>`;
}

function speakersCard(r) {
  const labels = model.recLabels(r);
  const speakers = model.recSpeakers(r);
  if (!speakers.length) return '';
  return h`<section class="card">
    <div class="card-head"><h2>Speakers</h2><a class="ext" href="#/recording/${r.id}">Rename</a></div>
    <div class="spk-list">${speakers.map((s) => h`<p class="spk-row ${colorFor(s.label, labels)}"><span class="dot" aria-hidden="true"></span>
      <b>${model.speakerName(s.label, labels)}</b><small>${s.label} · ${percent(s.share)}</small></p>`)}</div>
  </section>`;
}

function deleteBlock(r) {
  if (model.recStatusOf(r) !== 'Saved') return '';
  return h`<div class="danger-zone tx-delete"><button type="button" class="btn ghost danger-text" data-act="rec-delete" data-id="${r.id}">${icon('trash', 18)}Delete transcript</button></div>`;
}

function tasksCard(r) {
  const ids = new Set(r.interactionIds || []);
  const tasks = model.live('Tasks').filter((t) => t.interactionId && ids.has(t.interactionId));
  if (!tasks.length) return '';
  return h`<section class="card">
    <div class="card-head"><h2>Tasks from this meeting</h2></div>
    <div class="list">${tasks.map((t) => {
    const c = model.getLive('Contacts', t.contactId);
    const who = t.owner === 'Them' ? (firstName(c && c.name) || 'Them') : 'You';
    return h`<a class="row link" href="#/tasks/${t.id}"><span class="main"><b class="${model.isOpen(t) ? '' : 'done'}">${t.title}</b>
      <small>${who}${t.dueAt ? ' · ' + fmtDate(t.dueAt) : ''}</small></span></a>`;
  })}</div>
  </section>`;
}

export const transcriptView = {
  id: 'transcript', navKey: 'people', live: true,
  get chrome() { return ui.desktop() ? 'tabs' : 'sub'; },
  title: (route) => {
    const r = model.getLive('Recordings', route.parts[1]);
    return r ? model.recTitle(r) : 'Transcript';
  },
  render(route) {
    const r = model.getLive('Recordings', route.parts[1]);
    const desktop = ui.desktop();
    if (tx.id !== route.parts[1]) Object.assign(tx, { id: route.parts[1], q: '', all: false });
    if (!r || !['Saved', 'Ready'].includes(model.recStatusOf(r))) {
      return h`<div class="page narrow">${subHead({ title: 'Transcript', back: '#/today' })}
        ${empty('This transcript isn’t here anymore', 'The recording may have been discarded.')}</div>`;
    }
    const people = model.recPeople(r);
    const first = people[0];
    const back = first ? '#/people/' + first.id : '#/review';
    const meta = ['Meeting', fmtDay(r.recordedAt), lengthWords(r.durationSec)].filter(Boolean).join(' · ');
    const main = (r.interactionIds || [])[0];
    const claude = main ? transcriptClaudeBlock(main) : '';
    const search = h`<label class="search-box">${icon('search', 18)}<input type="search" name="tx-q" value="${tx.q}"
      placeholder="Search the transcript" aria-label="Search the transcript" data-skip></label>`;
    const linesCard = h`<section class="card tx-card">
      <div class="card-head"><h2>Transcript</h2>${desktop ? '' : h`<a class="ext" href="#/recording/${r.id}">Rename speakers</a>`}</div>
      ${search}
      <div id="tx-body">${txLines(r)}</div>
    </section>`;
    const head = h`<p class="eyebrow">${meta}</p>
      ${people.length ? h`<p class="muted">With ${people.map((c, n) => h`${n ? ', ' : ''}<a href="#/people/${c.id}">${c.name}</a>`)} · transcribed on your desktop</p>` : ''}`;
    if (desktop) {
      return h`<div class="page wide tx-desk">
        ${first ? h`<p class="crumbs"><a href="#/people">People</a> › <a href="#/people/${first.id}">${first.name}</a></p>` : ''}
        ${topHead({ title: model.recTitle(r) })}
        ${head}
        <div class="tx-grid">
          ${linesCard}
          <div class="stack">${claude ? h`<section class="card"><div class="card-head"><h2>Claude</h2></div><div class="card-body">${claude}</div></section>` : ''}
            ${speakersCard(r)}${tasksCard(r)}${filesCard(r)}${deleteBlock(r)}</div>
        </div>
      </div>`;
    }
    return h`<div class="page narrow tx-page">
      ${subHead({ title: '', back })}
      <h1 class="tx-title">${model.recTitle(r)}</h1>
      ${head}
      ${claude ? h`<div class="stack tight">${claude}</div>` : ''}
      ${tasksCard(r)}
      ${linesCard}
      ${filesCard(r)}
      ${deleteBlock(r)}
    </div>`;
  },
  mount(el, route) {
    const id = route.parts[1];
    const r = model.getLive('Recordings', id);
    if (r && !sync.recTranscriptHere(id)) loadLines(id);
  },
  input(el) {
    if (el.name !== 'tx-q') return;
    tx.q = el.value.trim();
    const r = model.getLive('Recordings', tx.id);
    const box = document.getElementById('tx-body');
    if (box && r) box.innerHTML = String(txLines(r));
  },
  get act() { return transcriptActs(); }
};

let txActs = null;
function transcriptActs() {
  if (txActs) return txActs;
  txActs = Object.assign({}, claudeActs, {
    'tx-all'() {
      tx.all = true;
      ui.render();
    },
    async 'rec-delete'(el) {
      const r = model.getLive('Recordings', el.dataset.id);
      if (!r) return;
      const ok = await ask({ title: 'Delete this transcript?',
        body: 'It’s deleted from Skyway, and the meeting stays in their history. The audio and the text copy stay in OneDrive › Skyway, where you can delete them yourself.',
        ok: 'Delete', danger: true });
      if (!ok) return;
      const first = model.recPeople(r)[0];
      try {
        await sync.recDiscard(r.id);
      } catch (err) {
        if (err.code === 'offline') throw new Error('You’re offline. Delete it when you’re connected.');
        throw err;
      }
      toast('Transcript deleted.');
      // Their page, where the meeting still is: Back if that's where you came from, otherwise in place of this one.
      ui.backTo(first ? '#/people/' + first.id : '#/review');
    },
    async 'copy-file'(el) {
      const path = oneDrivePath(el.dataset.path);
      try {
        await navigator.clipboard.writeText(path);
        toast('Copied. On your desktop, press Windows+R, paste and press Enter to open the ' + (el.dataset.what === 'audio' ? 'recording.' : 'text copy.'), { ms: 7000 });
      } catch (err) {
        toast('It’s in OneDrive at ' + path, { ms: 9000 });
      }
    }
  });
  return txActs;
}

/** "Transcript", in a history entry's row of links, when the entry has a saved recording ("Transcript 1", "Transcript 2" for a meeting recorded in parts). */
export function transcriptLink(i) {
  const recs = model.recordingsFor(i.id);
  return h`${recs.map((r, n) => h`<a class="ext" href="#/transcript/${r.id}">${icon('mic', 14)}${recs.length > 1 ? 'Transcript ' + (n + 1) : 'Transcript'}</a>`)}`;
}

/* ------------------------------------------------------------ settings */

function setRow(label, detail, control) {
  return h`<div class="setrow"><span class="main"><b>${label}</b>${detail ? h`<small>${detail}</small>` : ''}</span>${control || ''}</div>`;
}

/** How your desktop is doing with recordings, for Settings: { tone, chip, text }. */
export function recordingsState() {
  if (!recordingsAvailable()) return { tone: 'quiet', chip: 'Needs update', text: 'Meeting recordings need brain version 1.7.0. Follow step 9 of the setup guide.' };
  if (!model.recordingsOn()) return { tone: 'quiet', chip: 'Off', text: 'Off. Recordings wait in OneDrive.' };
  const d = model.recDesktop();
  if (!d.everSeen) return { tone: 'warn', chip: 'Not set up', text: 'Your desktop hasn’t checked in about recordings yet. Step 9 of the setup guide sets it up.' };
  if (!d.online) return { tone: 'warn', chip: 'Offline', text: 'Your desktop was last seen ' + fmtDate(d.seenAt) + ' at ' + fmtTime(d.seenAt) + '. Recordings wait until it’s back.' };
  if (!d.ready) return { tone: 'warn', chip: 'Problem', text: d.problem || 'Your desktop isn’t ready to transcribe.' };
  return { tone: 'ok', chip: 'Ready', text: (d.engine || 'Ready') + ', on your desktop' };
}

/** The Meeting recordings rows in Settings › Claude and recordings. */
export function recordingsRows() {
  if (!recordingsAvailable()) return h`<p class="card-body muted">${recordingsState().text}</p>`;
  const st = recordingsState();
  const tone = st.tone === 'warn' ? 'late' : (st.tone === 'ok' ? 'soon' : 'quiet');
  const d = model.recDesktop();
  return h`
    ${setRow('Transcribe recordings', 'Your desktop transcribes recordings you share to OneDrive. The audio stays on your PC and in OneDrive.',
    h`<button type="button" class="switch" role="switch" aria-checked="${model.recordingsOn()}" aria-label="Transcribe recordings"
        data-act="toggle-recordings"><span></span></button>`)}
    ${setRow('Desktop PC', st.text, chip(st.chip, tone))}
    ${setRow('Recordings folder', 'OneDrive › Skyway › Recordings. On your phone, share a recording there from the OneDrive app or your recorder’s Share button.')}
    ${setRow('Your voice', d.voice ? 'Your desktop knows your voice and marks you in new recordings. It never leaves your PC.'
    : 'Not learned yet. Mark yourself when you save a recording, and your desktop learns your voice from it.',
    d.voice || model.setting('recordingsVoiceReset') ? h`<button type="button" class="btn small secondary" data-act="forget-voice">Forget my voice</button>` : '')}
    ${setRow('Speech model', 'NVIDIA Parakeet, on your desktop’s processor. Nothing is sent anywhere to be transcribed.', h`<span class="setval">On this PC</span>`)}
    ${setRow('Transcripts saved to', 'The Transcripts tab in your Sheet, and a text copy in OneDrive › Skyway › Transcripts')}`;
}

export const recordingsSettingActs = {
  async 'toggle-recordings'() {
    const on = !model.recordingsOn();
    await store.save('Settings', { id: 'recordingsOn', value: on ? 'TRUE' : 'FALSE' });
    toast(on ? 'On. Your desktop starts looking in OneDrive › Skyway › Recordings within 5 minutes.' : 'Off. Recordings wait in OneDrive until you turn it back on.', { ms: 5000 });
  },
  async 'forget-voice'() {
    const ok = await ask({ title: 'Forget your voice?', body: 'Your desktop deletes what it learned about your voice. It learns it again the next time you mark yourself in a recording.', ok: 'Forget it' });
    if (!ok) return;
    await store.save('Settings', { id: 'recordingsVoiceReset', value: new Date().toISOString() });
    toast('Done. Your desktop forgets your voice at its next look.');
  }
};
