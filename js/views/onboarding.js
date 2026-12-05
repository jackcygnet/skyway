// Skyway app · screens before the app: connect, first download, disconnected.

import * as store from '../store.js';
import * as sync from '../sync.js';
import * as model from '../model.js';
import { ui, ask } from '../main.js';
import { h, plural } from '../util.js';
import { icon } from '../icons.js';
import { cleanBrainUrl, brainUrlProblem } from '../brain.js';

function fmtCode(c) {
  const s = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.length > 4 ? s.slice(0, 4) + '-' + s.slice(4, 8) : s;
}

function logo() { return h`<div class="onb-logo">${icon('logo', 28)}</div>`; }

function showError(id, msg) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = msg;
  el.hidden = !msg;
}

/* --------------------------------------------------------------- connect */

export const connectView = {
  id: 'connect', chrome: 'bare', live: false,
  title: () => 'Connect',
  render() {
    const p = ui.pendingConnect || {};
    const already = sync.connected();
    return h`<div class="onb">
      ${logo()}
      <h1>Connect this device</h1>
      <p class="muted">Skyway keeps your network in your Google Sheet. A one-time code connects this device to it.</p>
      ${already ? h`<div class="note warn">This device is already connected as ${store.meta('deviceName') || 'a device'}.
        Connecting again starts it over, and anything not yet synced here is lost.</div>` : ''}
      <form class="stack" autocomplete="off">
        <label class="field"><span>Brain address</span>
          <input name="brainUrl" type="url" inputmode="url" spellcheck="false" autocapitalize="off"
            placeholder="https://script.google.com/macros/s/…/exec" value="${p.brainUrl || ''}"></label>
        <label class="field"><span>One-time code</span>
          <input name="code" class="code-input" spellcheck="false" autocapitalize="characters" maxlength="9"
            placeholder="XXXX-XXXX" value="${fmtCode(p.code)}"></label>
        <p class="error" id="connect-error" hidden></p>
        <button class="btn block" type="submit" id="connect-btn">Connect</button>
        ${already ? h`<button class="btn secondary block" type="button" data-act="keep">Keep the current connection</button>` : ''}
      </form>
      <details class="help">
        <summary>Where do I get these?</summary>
        <p>On a device that’s already connected: Settings, then Add a device. It shows a QR code for your phone’s camera.</p>
        <p>Or in your Google Sheet: the Skyway menu, then Add a device. Click its link, or copy the address and code.</p>
      </details>
    </div>`;
  },
  mount(el) {
    const f = el.querySelector('form');
    if (f && f.brainUrl.value && !f.code.value) f.code.focus();
  },
  input(el) {
    if (el.name === 'code') {
      const pos = el.value.length;
      el.value = fmtCode(el.value);
      if (pos >= el.value.length) el.setSelectionRange(el.value.length, el.value.length);
    }
  },
  async submit(form) {
    const url = cleanBrainUrl(form.brainUrl.value);
    const code = form.code.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const problem = brainUrlProblem(url);
    if (problem) return showError('connect-error', problem);
    if (code.length !== 8) return showError('connect-error', 'The code has 8 letters and numbers, like K7QM-3XPA.');
    if (sync.connected()) {
      const lost = store.pendingCount();
      const ok = await ask({
        title: 'Start this device over?',
        body: lost ? plural(lost, 'change') + ' on this device haven’t synced and will be lost.' : 'Everything comes back from your Sheet.',
        ok: 'Start over', danger: !!lost
      });
      if (!ok) return;
    }
    const btn = document.getElementById('connect-btn');
    btn.disabled = true;
    btn.textContent = 'Connecting…';
    showError('connect-error', '');
    try {
      await sync.connect(url, code);
      ui.pendingConnect = null;
      ui.onboarding = null;
      ui.render();
      sync.syncNow();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Connect';
      showError('connect-error', err.message);
    }
  },
  act: {
    keep() {
      ui.pendingConnect = null;
      ui.onboarding = null;
      ui.render();
    }
  }
};

/* --------------------------------------------------------- first download */

export const firstSyncView = {
  id: 'first-sync', chrome: 'bare', live: true,
  title: () => 'Downloading',
  render() {
    const s = sync.syncStatus();
    const n = model.people().length;
    const failed = s.state === 'error' || s.state === 'offline';
    return h`<div class="onb center">
      ${logo()}
      <h1>${failed ? 'Couldn’t download yet' : 'Getting your network'}</h1>
      <p class="muted">${failed ? s.message : (n ? plural(n, 'person', 'people') + ' so far…' : 'Downloading from your Sheet…')}</p>
      ${failed ? h`<button class="btn block" data-act="retry">Try again</button>
        <button class="btn secondary block" data-act="skip">Continue without it</button>` : h`<div class="spinner" aria-hidden="true"></div>`}
    </div>`;
  },
  act: {
    retry() { sync.syncNow(); },
    async skip() { await store.setMeta({ skipFirstSync: true }); }
  }
};

/* ------------------------------------------------------------ disconnected */

export const disconnectedView = {
  id: 'disconnected', chrome: 'bare', live: false,
  title: () => 'Disconnected',
  render() {
    const d = store.meta('disconnected') || {};
    return h`<div class="onb">
      ${logo()}
      <h1>This device was disconnected</h1>
      <p class="muted">${d.code === 'revoked' ? 'It was revoked from Skyway’s device list, so its copy of your network was erased.'
    : 'The brain no longer recognizes this device, so its copy of your network was erased.'}</p>
      ${d.lost ? h`<div class="note warn">${plural(d.lost, 'change')} made here hadn’t synced and couldn’t be kept.</div>` : ''}
      <button class="btn block" data-act="again">Connect again</button>
    </div>`;
  },
  act: {
    async again() {
      await store.setMeta({ disconnected: undefined });
      ui.render();
    }
  }
};
