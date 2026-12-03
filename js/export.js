// Skyway app · Export to Excel: every tab this device has, in one workbook,
// with the Sheet's columns in the Sheet's order. Made here from what's on
// this device (changes still waiting to sync included), so it works offline.

import * as store from './store.js';
import { SHEET_TABS, SETTING_KEYS } from './columns.js';
import { xlsxBlob } from './xlsx.js';
import { todayYmd } from './util.js';

const WIDTHS = {
  id: 22, name: 24, email: 28, emails: 30, subject: 36, summary: 50, notes: 50, title: 30,
  details: 60, lastError: 50, description: 60, value: 28, message: 60
};

/** A stored value as an Excel cell, by the column's type. */
export function cellValue(v, type) {
  if (v === null || v === undefined || v === '') return '';
  switch (type) {
    case 'bool':
      if (typeof v === 'boolean') return v;
      if (/^(true|yes|1)$/i.test(String(v))) return true;
      if (/^(false|no|0)$/i.test(String(v))) return false;
      return String(v);
    case 'number': {
      const n = typeof v === 'number' ? v : Number(v);
      return isFinite(n) ? n : String(v);
    }
    case 'datetime': {
      const d = new Date(v);
      return isNaN(d.getTime()) ? String(v) : d;
    }
    case 'date':
      return /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? { ymd: String(v) } : String(v);
    case 'list':
      return Array.isArray(v) ? v.filter((x) => x !== null && x !== undefined && x !== '').join('; ') : String(v);
    default:
      return typeof v === 'object' ? JSON.stringify(v) : String(v);
  }
}

function sortRows(tab, rows) {
  if (tab === 'Settings') {
    const at = (r) => { const k = SETTING_KEYS.indexOf(r.id); return k < 0 ? SETTING_KEYS.length : k; };
    return rows.sort((a, b) => at(a) - at(b) || String(a.id).localeCompare(String(b.id)));
  }
  return rows.sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) ||
    String(a.id).localeCompare(String(b.id)));
}

/** The workbook's sheets, from this device's copy. Removed rows are left out. */
export function exportSheets() {
  return SHEET_TABS.map(([tab, cols]) => {
    const t = store.table(tab);
    const rows = sortRows(tab, t ? Array.from(t.values()).filter((r) => r && !r.deleted) : []);
    return {
      name: tab,
      header: cols.map((c) => c[0]),
      rows: rows.map((r) => cols.map(([name, type]) => cellValue(r[name], type))),
      widths: cols.map(([name, type]) => WIDTHS[name] || (type === 'date' || type === 'datetime' ? 18 : 14))
    };
  });
}

export function exportFileName() {
  return 'Skyway export ' + todayYmd() + '.xlsx';
}

/** Builds the workbook and hands it to the browser as a download. */
export async function downloadExcel() {
  const sheets = exportSheets();
  const name = exportFileName();
  const blob = await xlsxBlob(sheets, { title: name.replace(/\.xlsx$/, '') });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return { name, tabs: sheets.length, rows: sheets.reduce((n, s) => n + s.rows.length, 0), bytes: blob.size };
}
