// Skyway app · a small Excel (.xlsx) writer: one sheet per tab, a bold
// header row, real dates, filters on every column. The same layout as the
// desktop collector's weekly backup, made here on the device.

const enc = new TextEncoder();
const ILLEGAL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;
const EPOCH = Date.UTC(1899, 11, 30);
const STYLE_HEADER = 1, STYLE_DATE = 2, STYLE_DATETIME = 3, STYLE_TEXT = 4;

function colName(n) {
  let s = '';
  n += 1;
  while (n) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function text(v) {
  let s = String(v).replace(ILLEGAL, '');
  if (s.length > 32000) s = s.slice(0, 32000) + '…';
  return esc(s);
}

/** Days since Excel's epoch, from the device's own clock (Excel has no time zones). */
function serialOf(d) {
  const local = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
  return (local - EPOCH) / 86400000;
}

/**
 * One cell. Values: '' or null (empty), true/false, a number, a Date (a day
 * and time), { ymd: 'YYYY-MM-DD' } (a day), or text.
 */
function cell(ref, v, header) {
  if (v === null || v === undefined || v === '') return '';
  if (header) return '<c r="' + ref + '" t="inlineStr" s="' + STYLE_HEADER + '"><is><t xml:space="preserve">' + text(v) + '</t></is></c>';
  if (typeof v === 'boolean') return '<c r="' + ref + '" t="b"><v>' + (v ? 1 : 0) + '</v></c>';
  if (typeof v === 'number') return isFinite(v) ? '<c r="' + ref + '"><v>' + v + '</v></c>' : '';
  if (v instanceof Date) {
    if (isNaN(v.getTime())) return '';
    return '<c r="' + ref + '" s="' + STYLE_DATETIME + '"><v>' + serialOf(v).toFixed(8) + '</v></c>';
  }
  if (typeof v === 'object' && v.ymd) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.ymd);
    if (!m) return cell(ref, v.ymd);
    const n = Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - EPOCH) / 86400000);
    return '<c r="' + ref + '" s="' + STYLE_DATE + '"><v>' + n + '</v></c>';
  }
  return '<c r="' + ref + '" t="inlineStr" s="' + STYLE_TEXT + '"><is><t xml:space="preserve">' + text(v) + '</t></is></c>';
}

function sheetXml(header, rows, widths) {
  const parts = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
    '</sheetView></sheetViews>', '<sheetFormatPr defaultRowHeight="15"/>'];
  if (header.length) {
    parts.push('<cols>');
    header.forEach((_, i) => {
      parts.push('<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + (widths[i] || 14) + '" customWidth="1"/>');
    });
    parts.push('</cols>');
  }
  parts.push('<sheetData>');
  parts.push('<row r="1">' + header.map((hd, i) => cell(colName(i) + '1', hd, true)).join('') + '</row>');
  rows.forEach((row, k) => {
    const r = k + 2;
    parts.push('<row r="' + r + '">' + row.map((v, i) => cell(colName(i) + r, v)).join('') + '</row>');
  });
  parts.push('</sheetData>');
  if (header.length) parts.push('<autoFilter ref="A1:' + colName(header.length - 1) + Math.max(1, rows.length + 1) + '"/>');
  parts.push('</worksheet>');
  return parts.join('');
}

const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd h:mm AM/PM"/></numFmts>' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font>' +
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font></fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF2A47AE"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>';

/** The files inside the workbook: [[path, xml]]. sheets: [{ name, header, rows, widths }]. */
export function workbookFiles(sheets, opts) {
  const o = opts || {};
  const created = (o.created || new Date()).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const names = [];
  sheets.forEach((s) => {
    let n = String(s.name).replace(/[[\]:*?\/\\]/g, ' ').slice(0, 31) || 'Sheet';
    while (names.includes(n)) n = n.slice(0, 28) + ' ' + names.length;
    names.push(n);
  });
  const ct = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'];
  sheets.forEach((_, i) => ct.push('<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ' +
    'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'));
  ct.push('</Types>');
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
    '</Relationships>';
  const wb = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'];
  const wbRels = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'];
  names.forEach((n, i) => {
    wb.push('<sheet name="' + esc(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>');
    wbRels.push('<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" ' +
      'Target="worksheets/sheet' + (i + 1) + '.xml"/>');
  });
  wb.push('</sheets></workbook>');
  wbRels.push('<Relationship Id="rId' + (names.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>');
  wbRels.push('</Relationships>');
  const core = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
    'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    '<dc:title>' + text(o.title || 'Skyway export') + '</dc:title><dc:creator>Skyway</dc:creator>' +
    '<dcterms:created xsi:type="dcterms:W3CDTF">' + created + '</dcterms:created></cp:coreProperties>';
  const app = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">' +
    '<Application>Skyway</Application></Properties>';
  const files = [
    ['[Content_Types].xml', ct.join('')],
    ['_rels/.rels', rels],
    ['docProps/core.xml', core],
    ['docProps/app.xml', app],
    ['xl/workbook.xml', wb.join('')],
    ['xl/_rels/workbook.xml.rels', wbRels.join('')],
    ['xl/styles.xml', STYLES]
  ];
  sheets.forEach((s, i) => files.push(['xl/worksheets/sheet' + (i + 1) + '.xml', sheetXml(s.header, s.rows, s.widths || [])]));
  return files;
}

/* ------------------------------------------------------------------- zip */

let crcTable = null;

function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/** Squeezes bytes with the browser's own deflate, or returns null where it has none. */
async function deflate(bytes) {
  if (typeof CompressionStream !== 'function') return null;
  let cs;
  try { cs = new CompressionStream('deflate-raw'); } catch (err) { return null; }
  const out = await new Response(new Blob([bytes]).stream().pipeThrough(cs)).arrayBuffer();
  return new Uint8Array(out);
}

function dosTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  };
}

/** A zip file from [[path, text]]. */
export async function zip(entries, when) {
  const t = dosTime(when || new Date());
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const [path, body] of entries) {
    const name = enc.encode(path);
    const data = typeof body === 'string' ? enc.encode(body) : body;
    const crc = crc32(data);
    const packed = await deflate(data);
    const stored = !packed || packed.length >= data.length;
    const out = stored ? data : packed;
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true);
    head.setUint16(6, 0x0800, true);
    head.setUint16(8, stored ? 0 : 8, true);
    head.setUint16(10, t.time, true);
    head.setUint16(12, t.date, true);
    head.setUint32(14, crc, true);
    head.setUint32(18, out.length, true);
    head.setUint32(22, data.length, true);
    head.setUint16(26, name.length, true);
    head.setUint16(28, 0, true);
    chunks.push(new Uint8Array(head.buffer), name, out);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, stored ? 0 : 8, true);
    cd.setUint16(12, t.time, true);
    cd.setUint16(14, t.date, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, out.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + out.length;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  return new Blob(chunks.concat(central, [new Uint8Array(end.buffer)]),
    { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/** An .xlsx file as a Blob. sheets: [{ name, header, rows, widths }]. */
export function xlsxBlob(sheets, opts) {
  const o = opts || {};
  return zip(workbookFiles(sheets, o), o.created);
}
