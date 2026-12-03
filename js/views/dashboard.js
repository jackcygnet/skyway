// Skyway app · Dashboard: how you've kept in touch lately, who's going cold,
// and who's in each tier. Everything is worked out on this device.
// Bar sizes travel as data-h and data-w and are set in mount(): the app's
// security policy doesn't allow style attributes in markup.

import * as store from '../store.js';
import * as model from '../model.js';
import * as stats from '../stats.js';
import { ui, toast } from '../main.js';
import { h, plural } from '../util.js';
import { icon } from '../icons.js';
import { avatar, topHead, subHead, peopleCount } from './parts.js';
import { downloadExcel } from '../export.js';

const COLD_SHOWN = { desktop: 5, phone: 3 };

function rangeControl(range, desktop) {
  return h`<div class="seg ${desktop ? 'inline' : ''}" role="group" aria-label="Time range">
    ${stats.rangeChoices(desktop).map(([v, label]) => h`<button type="button" data-act="range" data-value="${v}"
      aria-pressed="${v === range}">${label}</button>`)}
  </div>`;
}

function tiles(d) {
  return h`<div class="tiles">${d.tiles.map((t) => h`<div class="tile" data-tile="${t.key}">
    <p>${t.label}</p><b>${t.value}</b></div>`)}</div>`;
}

/* ------------------------------------------------------------ the chart */

function chart(d) {
  const per = d.periods;
  const unit = d.unit;
  const title = 'Check-ins per ' + unit;
  const name = (p) => (unit === 'week' ? 'Week of ' : '') + p.full;
  const edge = (k) => (k < 2 ? 'edge-l' : (k >= per.length - 2 ? 'edge-r' : ''));
  return h`<section class="card chart-card" aria-labelledby="chart-h">
    <h2 id="chart-h">${title}</h2>
    <p class="sub">Any direct contact, either direction · ${d.label}</p>
    <div class="plot">
      <div class="gridlines" aria-hidden="true">
        <span class="g0"><i>0</i></span>
        <span class="g50"><i>${d.max / 2}</i></span>
        <span class="g100"><i>${d.max}</i></span>
      </div>
      <div class="cols">
        ${per.map((p, k) => h`<button type="button" class="col ${edge(k)}" aria-label="${name(p)}: ${plural(p.n, 'check-in')}">
          <span class="bar ${p.n ? '' : 'zero'}" data-h="${(p.n / d.max * 100).toFixed(2)}">
            ${k === per.length - 1 ? h`<span class="val">${p.n}</span>` : ''}
            <span class="tip"><span><b>${p.n}</b> ${p.n === 1 ? 'check-in' : 'check-ins'}</span><small>${name(p)}</small></span>
          </span>
        </button>`)}
      </div>
    </div>
    <div class="xlabels" aria-hidden="true">${per.map((p) => h`<span>${p.short}</span>`)}</div>
    <table class="sr-only">
      <caption>${title}, ${d.label}</caption>
      <thead><tr><th scope="col">${unit === 'week' ? 'Week of' : 'Month'}</th><th scope="col">Check-ins</th></tr></thead>
      <tbody>${per.map((p) => h`<tr><td>${p.full}</td><td>${p.n}</td></tr>`)}</tbody>
    </table>
  </section>`;
}

/** Horizontal bars: [{ name, n, href }]. inline puts the name, bar and number on one line. */
function hbars(rows, inline) {
  const max = Math.max.apply(null, rows.map((r) => r.n).concat([1]));
  const bar = (r) => h`<span class="hb-track" aria-hidden="true"><span class="hb-fill" data-w="${(r.n / max * 100).toFixed(2)}"></span></span>`;
  const inner = (r) => (inline
    ? h`<span class="hb-name">${r.name}</span>${bar(r)}<b class="hb-n">${r.n}</b>`
    : h`<span class="hb-top"><span class="hb-name">${r.name}</span><b class="hb-n">${r.n}</b></span>${bar(r)}`);
  return h`<ul class="hbars ${inline ? 'inline' : ''}">${rows.map((r) => h`<li>${r.href
    ? h`<a href="${r.href}" aria-label="${r.name}: ${r.n}">${inner(r)}</a>`
    : h`<div aria-label="${r.name}: ${r.n}">${inner(r)}</div>`}</li>`)}</ul>`;
}

function typesCard(d) {
  const range = d.label.replace(/^last /, '');
  return h`<section class="card" aria-labelledby="types-h">
    <div class="dash-head"><h2 id="types-h">How you keep in touch</h2>
      <p class="sub">Same ${range} · ${plural(d.total, 'check-in')}</p></div>
    ${hbars(d.types)}
  </section>`;
}

function tiersCard(desktop) {
  const t = stats.tierCounts();
  const rows = t.rows.map((r) => ({ name: r.name, n: r.n, href: r.f ? '#/people?f=' + encodeURIComponent(r.f) : '' }));
  return h`<section class="card" aria-labelledby="tiers-h">
    <div class="dash-head"><h2 id="tiers-h">People by tier</h2>${desktop ? h`<p class="sub">${peopleCount(t.total)}</p>` : ''}</div>
    ${hbars(rows, !desktop)}
  </section>`;
}

/* ----------------------------------------------------------- going cold */

function statusEl(s) {
  return s.tone === 'late' ? h`<span class="chip late">${s.text}</span>` : h`<span class="status-text">${s.text}</span>`;
}

function coldCard(desktop) {
  const list = stats.goingCold();
  const shown = list.slice(0, desktop ? COLD_SHOWN.desktop : COLD_SHOWN.phone);
  const more = list.length > shown.length;
  const body = !list.length
    ? h`<p class="card-body muted cold-empty">${icon('checkCircle', 18)} No one is going cold. Every check-in is more than two weeks away.</p>`
    : desktop
      ? h`<div class="cold-list">${shown.map((x) => h`<a class="cold-row" href="#/people/${x.c.id}">
          <span class="who">${avatar(x.c, 'sm')}<span class="main"><b>${x.c.name || 'No name'}</b><small>${x.c.tier || 'No tier'}</small></span></span>
          <span class="last">${stats.lastContactText(x) || 'No contact yet'}</span>
          <span class="st">${statusEl(stats.coldStatus(x, true))}</span></a>`)}</div>`
      : h`<div class="list">${shown.map((x) => {
        // The date comes first: on a narrow phone the end of the line is what gets cut off.
        const last = stats.lastContactText(x);
        const line = (last ? 'Last contact ' + last.split(' · ')[0] : 'No contact yet') + ' · ' + (x.c.tier || 'No tier');
        return h`<a class="row link" href="#/people/${x.c.id}">${avatar(x.c, 'sm')}
          <span class="main"><b>${x.c.name || 'No name'}</b><small>${line}</small></span>${statusEl(stats.coldStatus(x, false))}</a>`;
      })}</div>`;
  return h`<section class="card cold-card" aria-labelledby="cold-h">
    <div class="dash-head row-head"><h2 id="cold-h">Going cold</h2>
      ${more ? h`<a class="link" href="#/people?f=cold">See all ${list.length}</a>` : ''}</div>
    ${body}
  </section>`;
}

/* --------------------------------------------------------------- screen */

function exportButton() {
  return h`<button type="button" class="btn small secondary" data-act="export-excel">${icon('download', 16)}Export to Excel</button>`;
}

let exporting = false;

/** Shared with Settings › Your data. */
export async function exportExcel() {
  if (exporting) return;
  exporting = true;
  try {
    const r = await downloadExcel();
    toast('Saved “' + r.name + '” to your downloads');
  } finally {
    exporting = false;
  }
}

export default {
  id: 'dashboard', chrome: 'sub', navKey: 'dashboard', live: true,
  title: () => 'Dashboard',
  render() {
    const desktop = ui.desktop();
    const range = stats.normRange(store.meta('dashRange'));
    const d = stats.dashboard(range, desktop);
    if (!model.people().length) {
      return h`<div class="page ${desktop ? 'wide' : ''} dash">
        ${desktop ? topHead({ title: 'Dashboard' }) : subHead({ title: 'Dashboard', back: '#/more' })}
        <div class="card empty"><b>Nothing to show yet</b><p>Add people and log a few conversations, and your dashboard fills in.</p>
          <a class="btn" href="#/people/new">${icon('userPlus', 18)}Add a person</a></div>
      </div>`;
    }
    if (desktop) {
      return h`<div class="page wide dash">
        ${topHead({ title: 'Dashboard', actions: h`${rangeControl(range, true)}${exportButton()}` })}
        ${tiles(d)}
        <div class="dash-row">${chart(d)}${typesCard(d)}</div>
        <div class="dash-row">${coldCard(true)}${tiersCard(true)}</div>
      </div>`;
    }
    return h`<div class="page dash">
      ${subHead({ title: 'Dashboard', back: '#/more' })}
      ${rangeControl(range, false)}
      ${tiles(d)}
      ${chart(d)}
      ${coldCard(false)}
      ${tiersCard(false)}
    </div>`;
  },
  mount(el) {
    el.querySelectorAll('.dash [data-h]').forEach((b) => { b.style.height = b.dataset.h + '%'; });
    el.querySelectorAll('.dash [data-w]').forEach((b) => { b.style.width = b.dataset.w + '%'; });
  },
  act: {
    range: async (el) => {
      await store.setMeta({ dashRange: stats.normRange(el.dataset.value) });
      ui.render();
    },
    'export-excel': () => exportExcel()
  }
};
