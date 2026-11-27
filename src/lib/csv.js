/* RFC 4180 CSV export / import (Excel-compatible, UTF-8 with BOM). */

function cell(v) {
  if (v == null) return '';
  let s = typeof v === 'number' ? String(v) : String(v);
  // Neutralise spreadsheet formula injection (=, +, -, @ at the start of text).
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/* columns: [[header, row => value], ...] */
export function toCSV(rows, columns) {
  const lines = [columns.map(([h]) => cell(h)).join(',')];
  for (const r of rows) lines.push(columns.map(([, f]) => cell(f(r))).join(','));
  return '﻿' + lines.join('\r\n') + '\r\n';
}

export function parseCSV(text) {
  const s = String(text || '').replace(/^﻿/, '');
  const rows = [];
  let row = [], field = '', i = 0, quoted = false;
  while (i < s.length) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"' && field === '') { quoted = true; i++; continue; }
    if (c === ',') { row.push(field); field = ''; i++; continue; }
    if (c === '\r') { i++; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += c; i++;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

/* Parses CSV into objects keyed by normalised header ("Selling Price" -> "sellingprice"). */
export function csvObjects(text) {
  const rows = parseCSV(text);
  if (!rows.length) return [];
  const heads = rows[0].map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
  return rows.slice(1).map((r, idx) => {
    const o = { _row: idx + 2 };
    heads.forEach((h, i) => { o[h] = (r[i] ?? '').trim().replace(/^'(?=[=+\-@])/, ''); });
    return o;
  });
}
