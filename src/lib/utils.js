/* Pure helpers shared across the app: money, Nepal time, text and ids.
 * Nepal (Asia/Kathmandu) is a fixed UTC+05:45 with no daylight saving, so
 * date keys can be computed with a constant offset. */

export const TZ = 'Asia/Kathmandu';
const NPT_OFFSET_MS = (5 * 60 + 45) * 60 * 1000;

/* ---------- numbers & money ---------- */
export function num(v) { const x = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(x) ? x : 0; }
export function round2(v) { const x = Number(v) || 0; return Math.round((x + (x >= 0 ? Number.EPSILON : -Number.EPSILON)) * 100) / 100; }
export function sumBy(arr, f) { return round2(arr.reduce((a, x) => a + (Number(f(x)) || 0), 0)); }

const moneyFmt = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const money2Fmt = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/* "Rs. 1,20,000" (Indian/Nepali digit grouping) */
export function money(v) { const r = round2(v); return (r < 0 ? '−Rs. ' : 'Rs. ') + moneyFmt.format(Math.abs(r)); }
/* Always two decimals — for invoices. */
export function money2(v) { const r = round2(v); return (r < 0 ? '−Rs. ' : 'Rs. ') + money2Fmt.format(Math.abs(r)); }

/* ---------- Nepal time ---------- */
export function nowIso() { return new Date().toISOString(); }
/* 'YYYY-MM-DD' of an instant in Nepal time. */
export function dayKey(iso) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  return new Date(t + NPT_OFFSET_MS).toISOString().slice(0, 10);
}
export function monthKey(iso) { return dayKey(iso).slice(0, 7); }
export function todayKey() { return dayKey(nowIso()); }
/* Value for <input type="datetime-local"> showing Nepal wall-clock time. */
export function toInputDateTime(iso) {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? '' : new Date(t + NPT_OFFSET_MS).toISOString().slice(0, 16);
}
/* Nepal wall-clock 'YYYY-MM-DDTHH:mm' -> ISO instant ('' if invalid). */
export function fromInputDateTime(v) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v || '')) return '';
  const t = Date.parse(v + ':00+05:45');
  return Number.isNaN(t) ? '' : new Date(t).toISOString();
}
/* Nepal calendar day 'YYYY-MM-DD' -> ISO instant at local noon (safe from day shifts). */
export function fromInputDate(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '')) return '';
  const t = Date.parse(v + 'T12:00:00+05:45');
  return Number.isNaN(t) ? '' : new Date(t).toISOString();
}
export function addDays(key, n) {
  const d = new Date(key + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function daysBetween(fromKey, toKey) {
  return Math.round((Date.parse(toKey + 'T00:00:00Z') - Date.parse(fromKey + 'T00:00:00Z')) / 86400000);
}

const dateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
const monthFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'short', year: 'numeric' });
export function fmtDate(iso) { const t = Date.parse(iso); return Number.isNaN(t) ? '' : dateFmt.format(t); }
export function fmtDateTime(iso) { const t = Date.parse(iso); return Number.isNaN(t) ? '' : dateTimeFmt.format(t); }
export function fmtDayKey(key) { return key ? fmtDate(key + 'T06:15:00Z') : ''; }
export function fmtMonthKey(key) { return key ? monthFmt.format(Date.parse(key + '-15T00:00:00Z')) : ''; }

/* ---------- text ---------- */
export function norm(v) { return String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase(); }
export function clean(v) { return String(v ?? '').trim().replace(/\s+/g, ' '); }
export function tokensOf(q) { return norm(q).split(' ').filter(Boolean); }
/* Every token must appear in the haystack (also matches with spaces removed: "10080" ~ "100/80"). */
export function matches(hay, tokens) {
  if (!tokens.length) return true;
  const h = norm(hay);
  const tight = h.replace(/[\s/\-.]/g, '');
  return tokens.every((k) => h.includes(k) || tight.includes(k.replace(/[\s/\-.]/g, '')));
}
export function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }
export function normPhone(v) { return String(v ?? '').replace(/[^\d+]/g, ''); }

export function uniq(arr) {
  const seen = new Set();
  const out = [];
  for (const v of arr) {
    const k = norm(v);
    if (v && !seen.has(k)) { seen.add(k); out.push(v); }
  }
  return out;
}

/* ---------- ids ---------- */
export function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  const b = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}
export function seqNo(prefix, n, width = 4) { return prefix + '-' + String(n).padStart(width, '0'); }

export function segCls(on, extra) {
  return 'seg-btn' + (extra ? ' ' + extra : '') + (on ? ' seg-on' : '');
}

export const PAY_METHODS = [['cash', 'Cash'], ['qr', 'QR'], ['bank', 'Bank']];
export const METHOD_LABEL = { cash: 'Cash', qr: 'QR (Fonepay / eSewa / Khalti)', bank: 'Bank transfer / Cheque' };
export const METHOD_SHORT = { cash: 'Cash', qr: 'QR', bank: 'Bank' };

export function productLabel(p) {
  if (!p) return '';
  return [p.size, p.brand, p.name && p.name !== p.size ? p.name : ''].filter(Boolean).join(' ').trim() || p.sku || 'Product';
}
