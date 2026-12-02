// Skyway app · past history (step 6): emails and meetings with someone from
// before you added them. Right after you save someone new, and from their
// page, Skyway looks in Gmail (the brain, right away) and asks your desktop
// to look in St. Thomas mail and calendars. You choose what goes into their
// history; nothing is added by itself.

import * as store from '../store.js';
import * as sync from '../sync.js';
import * as model from '../model.js';
import { ui, toast, ask } from '../main.js';
import { h, fmtDate, plural, firstName } from '../util.js';
import { icon, typeIcon } from '../icons.js';
import { sheetHead, empty } from './parts.js';

/* What this screen knows about the search it started. Kept while you stay on it. */
const state = {
  key: '',
  contactId: '',
  phase: 'idle',        // idle, searching, done, error
  result: null,         // the brain's answer: { emails, added, found, gmail, desktop, since, problem }
  error: '',
  unticked: new Set(),  // found items you unticked
  focusId: ''
};

function reset(route, c) {
  state.key = route.hash;
  state.contactId = c ? c.id : '';
  state.phase = 'idle';
  state.result = null;
  state.error = '';
  state.unticked = new Set();
  state.focusId = '';
}

function hasEmail(c) { return (c.emails || []).some((e) => String(e || '').trim()); }

function where(route, c) {
  return route.q.get('log') === '1' ? '#/log?who=' + c.id : '#/people/' + c.id;
}

/* ------------------------------------------------------------- the search */

async function search(c) {
  const id = c.id;
  state.phase = 'searching';
  state.error = '';
  ui.render();
  try {
    // Someone just saved has to reach the Sheet before the brain can look for them.
    if (store.pendingCount()) await sync.syncNow();
    let r;
    try {
      r = await sync.historySearch(id);
    } catch (err) {
      if (err.code !== 'not_found') throw err;
      await sync.syncNow();
      r = await sync.historySearch(id);
    }
    if (state.contactId !== id) return;
    state.result = r;
    state.phase = 'done';
    // Brings down what it found.
    await sync.syncNow();
  } catch (err) {
    if (state.contactId !== id) return;
    state.phase = 'error';
    state.error = err.code === 'offline' ? 'You’re offline.' :
      (err.code === 'unknown_action' ? 'The brain doesn’t know this request yet. Update it (step 6 of the setup guide).' : err.message);
  }
  if (state.contactId === id) ui.render();
}

/* --------------------------------------------------------------- pieces */

function sourceName(p) {
  if (p.source === 'Outlook') return 'St. Thomas';
  if (p.source === 'Calendar') return 'Calendar';
  return p.source || '';
}

function kindWords(p, c) {
  const who = firstName(c.name) || 'them';
  if (p.type === 'Email') {
    if (p.direction === 'Outbound') return 'Email to ' + who;
    if (p.direction === 'Inbound') return 'Email from ' + who;
    return 'Email with ' + who + ' on it';
  }
  return p.type || 'Meeting';
}

function foundItem(p, c) {
  const checked = !state.unticked.has(p.id);
  const meta = [fmtDate(p.occurredAt), kindWords(p, c), sourceName(p)].filter(Boolean).join(' · ');
  return h`<li class="found-item">
    <input type="checkbox" id="pf-${p.id}" data-pst="${p.id}" ${checked ? 'checked' : ''}>
    <label for="pf-${p.id}">
      <span class="meta">${icon(typeIcon(p.type), 14)}${meta}</span>
      <b>${p.subject || '(No subject)'}</b>
      ${p.summary ? h`<span class="text">${p.summary}</span>` : ''}
      ${p.countsAsCheckIn === false ? h`<span class="nocount">Won’t restart the check-in clock${p.type === 'Email' ? ' (' + firstName(c.name) + ' was copied, or it went to a big group)' : ' (a big meeting)'}</span>` : ''}
    </label>
  </li>`;
}

function previewNote(c, chosen) {
  if (!chosen.length) return '';
  const first = firstName(c.name) || c.name;
  const p = model.pastPreview(c, chosen);
  if (!p) return h`<p class="note-text">${first}’s check-in clock stays the same: none of these count as a check-in.</p>`;
  if (!p.moves) {
    return h`<p class="note-text">${first}’s last check-in (${fmtDate(p.last)}) is newer than all of these, so the check-in clock stays the same.</p>`;
  }
  if (!p.due) return h`<p class="note-text">With this history, ${first}’s last contact is <b>${fmtDate(p.last)}</b>.</p>`;
  if (p.overdue) {
    return h`<p class="note-text">With this history, ${first}’s last contact is ${fmtDate(p.last)}, so a check-in is <b>already due</b> (it came due ${fmtDate(p.due)}).</p>`;
  }
  return h`<p class="note-text">With this history, ${first}’s last contact is ${fmtDate(p.last)}, so the next check-in lands on <b>${fmtDate(p.due)}</b>.</p>`;
}

/** What the brain said beyond what's listed: the desktop's search, Gmail still going, a problem. */
function laterNotes(c) {
  const r = state.result;
  if (!r) return '';
  const first = firstName(c.name) || c.name;
  const lines = [];
  if (r.gmail === 'more') lines.push('Gmail has more to look through. The rest shows up on ' + first + '’s page within 15 minutes.');
  if (r.gmail === 'off') lines.push('Gmail reading is off (Settings), so Gmail wasn’t searched.');
  if (r.problem) lines.push('Gmail had a problem: ' + r.problem + ' Skyway tries again within 15 minutes.');
  if (r.desktop === 'queued') {
    lines.push('Your desktop looks in St. Thomas mail and calendars at its next check, usually within 15 minutes. ' +
      'Anything it finds shows up on ' + first + '’s page.');
  }
  if (!lines.length) return '';
  return h`<div class="later-notes">${lines.map((l) => h`<p class="muted small">${icon('clock', 14)}<span>${l}</span></p>`)}</div>`;
}

function savedCard(c, route) {
  const ev = route.q.get('event') ? model.getLive('Events', route.q.get('event')) : null;
  const line = [c.tier || '', ev ? 'tagged to ' + ev.name : ''].filter(Boolean).join(' · ');
  return h`<section class="saved-card">
    <span class="tick" aria-hidden="true">${icon('check', 22)}</span>
    <div><p class="big">${c.name} is saved</p>${line ? h`<p class="muted small">${line}</p>` : ''}</div>
  </section>`;
}

function body(c, route) {
  const first = firstName(c.name) || c.name;
  const isNew = route.q.get('new') === '1';
  const found = model.pastFound(c.id);
  const parts = [];
  if (isNew) parts.push(savedCard(c, route));

  if (!sync.brainAtLeast('1.5.0')) {
    parts.push(empty('Finding past history needs a brain update',
      'Follow step 6 of the setup guide to update the brain to version 1.5.0. Then open ' + first + '’s page and choose Find past history.'));
    return { parts, found: [] };
  }
  if (!hasEmail(c)) {
    parts.push(empty('No email address for ' + first,
      'Add an email address, and Skyway can look for past emails and meetings with ' + first + '.',
      h`<a class="btn secondary" href="#/people/${c.id}/edit">Add an email address</a>`));
    return { parts, found: [] };
  }

  if (found.length) {
    parts.push(h`<section class="stack tight" aria-labelledby="found-h">
      <div><h2 id="found-h" class="h2">We found past history with ${first}</h2>
        <p class="muted">From your email and calendars. ${isNew ? 'Add it so ' + first + '’s history starts complete.' : 'Add what belongs in ' + first + '’s history.'} Untick anything that doesn’t.</p></div>
      <ul class="found-list">${found.map((p) => foundItem(p, c))}</ul>
    </section>`);
    const chosen = found.filter((p) => !state.unticked.has(p.id));
    parts.push(previewNote(c, chosen));
  }

  if (state.phase === 'searching' || state.phase === 'starting') {
    parts.push(h`<div class="searching card"><span class="spinner" aria-hidden="true"></span>
      <div><b>${found.length ? 'Looking for more…' : 'Looking through your email and calendars…'}</b>
        <p class="muted small">This takes a few seconds. You can leave; anything found waits on ${first}’s page.</p></div></div>`);
  } else if (state.phase === 'error') {
    parts.push(h`<div class="note warn"><span>${icon('alert', 18)}</span><div>
      <p>Couldn’t search just now. ${state.error}</p>
      <p>Skyway also looks for new people by itself every 15 minutes, so anything it finds will wait on ${first}’s page.</p>
      <p class="note-actions"><button class="btn small" data-act="retry">Try again</button></p></div></div>`);
  } else if (state.phase === 'done' && !found.length) {
    const since = state.result && state.result.since ? fmtDate(state.result.since) : '';
    parts.push(empty('Nothing found in Gmail' + (since ? ' since ' + since : ''),
      'Past emails and meetings with ' + first + ' show up here and on their page when Skyway finds them.'));
  }
  if (state.phase === 'done' || found.length) parts.push(laterNotes(c));
  return { parts, found };
}

function foot(c, found, route) {
  const first = firstName(c.name) || c.name;
  if (!found.length) {
    return h`<footer class="sheet-foot"><button type="button" class="btn block big" data-act="done">${route.q.get('log') === '1' ? 'Log a conversation' : 'Done'}</button></footer>`;
  }
  const n = found.filter((p) => !state.unticked.has(p.id)).length;
  return h`<footer class="sheet-foot">
    <button type="button" class="btn block big" data-act="add" ${n ? '' : 'disabled'}>${n ? 'Add ' + plural(n, 'item') + ' to ' + first + '’s history' : 'Tick what to add'}</button>
    <button type="button" class="btn block ghost" data-act="later">Not now</button>
  </footer>`;
}

/* ----------------------------------------------------------------- view */

export default {
  id: 'past-history', chrome: 'sheet', navKey: 'people', live: true,
  title: () => 'Past history',
  render(route) {
    const c = model.getLive('Contacts', route.parts[1]);
    if (state.key !== route.hash) reset(route, c);
    if (!c) {
      return h`<div class="page">${sheetHead({ title: 'Past history', act: 'close', close: '#/people' })}
        ${empty('This person isn’t in Skyway anymore', 'They may have been merged into someone else or removed.')}</div>`;
    }
    const isNew = route.q.get('new') === '1';
    const b = body(c, route);
    return h`<div class="sheet past">
      ${sheetHead({ title: isNew ? 'Contact saved' : 'Past history with ' + (firstName(c.name) || c.name), act: 'close', close: where(route, c) })}
      <div class="sheet-body stack">${b.parts}</div>
      ${foot(c, b.found, route)}
    </div>`;
  },
  mount(el, route) {
    const c = model.getLive('Contacts', route.parts[1]);
    if (state.focusId) {
      const box = el.querySelector('#pf-' + state.focusId);
      if (box) box.focus();
      state.focusId = '';
    }
    // Look once per visit. "Review" from their page shows what's already found without searching again.
    if (c && state.phase === 'idle' && route.q.get('review') !== '1' && hasEmail(c) && sync.brainAtLeast('1.5.0')) {
      state.phase = 'starting';
      setTimeout(() => search(c), 0);
    }
  },
  change(el) {
    const id = el.dataset.pst;
    if (!id) return;
    if (el.checked) state.unticked.delete(id);
    else state.unticked.add(id);
    state.focusId = id;
    ui.render();
  },
  act: {
    close(el, ev, route) {
      const c = model.getLive('Contacts', route.parts[1]);
      ui.replace(c ? where(route, c) : '#/people');
    },
    done(el, ev, route) {
      const c = model.getLive('Contacts', route.parts[1]);
      ui.replace(c ? where(route, c) : '#/people');
    },
    later(el, ev, route) {
      const c = model.getLive('Contacts', route.parts[1]);
      if (!c) return ui.replace('#/people');
      toast('They’ll wait on ' + (firstName(c.name) || c.name) + '’s page.');
      ui.replace(where(route, c));
    },
    retry(el, ev, route) {
      const c = model.getLive('Contacts', route.parts[1]);
      if (c) search(c);
    },
    async add(el, ev, route) {
      const c = model.getLive('Contacts', route.parts[1]);
      if (!c) return;
      const found = model.pastFound(c.id);
      const chosen = found.filter((p) => !state.unticked.has(p.id));
      const skipped = found.filter((p) => state.unticked.has(p.id));
      if (!chosen.length) return;
      if (skipped.length) {
        const ok = await ask({
          title: 'Skip the ' + plural(skipped.length, 'item') + ' you unticked?',
          body: 'Skyway won’t offer ' + (skipped.length === 1 ? 'it' : 'them') + ' again. You can still log anything by hand.',
          ok: 'Add and skip', cancel: 'Go back'
        });
        if (!ok) return;
      }
      await store.saveMany(chosen.map((p) => ({ t: 'PastHistory', r: { id: p.id, status: 'Add' } }))
        .concat(skipped.map((p) => ({ t: 'PastHistory', r: { id: p.id, status: 'Skipped' } }))));
      toast('Adding ' + plural(chosen.length, 'item') + ' to ' + (firstName(c.name) || c.name) + '’s history. They show up after the next sync.', { ms: 5000 });
      ui.replace(where(route, c));
    }
  }
};

/** Marks everything found for someone as skipped, after asking. Used from their page. */
export async function skipAllPast(c) {
  const found = model.pastFound(c.id);
  if (!found.length) return false;
  const ok = await ask({
    title: 'Skip all ' + plural(found.length, 'item') + '?',
    body: 'None of them go into ' + (firstName(c.name) || c.name) + '’s history, and Skyway won’t offer them again.',
    ok: 'Skip all'
  });
  if (!ok) return false;
  await store.saveMany(found.map((p) => ({ t: 'PastHistory', r: { id: p.id, status: 'Skipped' } })));
  return true;
}
