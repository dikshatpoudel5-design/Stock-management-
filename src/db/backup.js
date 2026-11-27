/* Backups, snapshots and restore.
 *
 *  Backup FILES (protect against a wiped browser or a dead disk)
 *    - "Back up now" or the schedule (daily / weekly) writes a NEW versioned file
 *      kheral-backup-YYYY-MM-DD_HHMMSS.json into a folder you choose (File System
 *      Access API: Chrome / Edge on a computer). Older versions beyond "keep" are pruned.
 *    - Without a usable folder, "Back up now" downloads a file instead. A downloaded file is a
 *      one-off copy; the browser never updates it later.
 *    - Schedules only run while the app is open in a browser tab. Nothing runs when it is closed.
 *
 *  SNAPSHOTS (undo; stored inside this browser, last 14)
 *    - Taken daily, before every restore/import, and when a scheduled backup cannot reach
 *      the folder. They are lost if the browser's site data is cleared.
 *
 *  Every file carries a SHA-256 checksum of its data. Restore validates the file deeply
 *  (structure, checksum, duplicates, broken links) and replaces all records in ONE
 *  transaction: if anything fails, nothing is changed. */
import { DATA_STORES, DB_VERSION, readAll, runTx } from './idb.js';
import { requirePerm } from '../lib/permissions.js';
import { sha256, toHexBytes } from '../lib/hash.js';
import { dayKey, nowIso, uid } from '../lib/utils.js';
import { stockIntegrity } from '../lib/ledger.js';

export const BACKUP_APP = 'kheral-impourium';
export const BACKUP_FORMAT = 1;
const KEEP_SNAPSHOTS = 14;
const HISTORY_MAX = 100;
const FILE_RE = /^kheral-backup-\d{4}-\d{2}-\d{2}(_\d{6}(-\d+)?)?\.json$/;
export const DEFAULT_BACKUP_CONFIG = { schedule: 'daily', keep: 30 };
export const SCHEDULES = { daily: 'Daily', weekly: 'Weekly', manual: 'Manual only' };

/* ---------- this-device settings (never exported) ---------- */
export const getLocal = (key) => runTx(['local'], 'readonly', (t) => t.get('local', key)).then((r) => r?.value ?? null);
export const setLocal = (key, value) => runTx(['local'], 'readwrite', (t) => t.put('local', { id: key, value }));

/* ---------- building & checking backup files ---------- */
const enc = new TextEncoder();
export function checksumOf(data) { return 'sha256-' + toHexBytes(sha256(enc.encode(JSON.stringify(data)))); }

export async function exportAll() {
  const data = await readAll(DATA_STORES);
  return {
    app: BACKUP_APP, format: BACKUP_FORMAT, schema: DB_VERSION, exportedAt: nowIso(),
    counts: Object.fromEntries(DATA_STORES.map((s) => [s, data[s].length])),
    data
  };
}

/* Full backup object + its JSON text, with a checksum of the data section. */
export async function buildBackup() {
  const obj = await exportAll();
  obj.checksum = checksumOf(obj.data);
  const text = JSON.stringify(obj);
  return { obj, text, size: enc.encode(text).length };
}

const isStr = (v) => typeof v === 'string' && v.length > 0;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isDate = (v) => isStr(v) && !Number.isNaN(Date.parse(v));

/* Deep validation. Throws Error(listing the problems) if the file must not be restored.
 * Returns { counts, warnings } for a usable file. */
export function validateBackup(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('This file is not a backup (not JSON data).');
  if (obj.app !== BACKUP_APP) throw new Error('This file is not a Kheral Impourium backup.');
  if (obj.format !== BACKUP_FORMAT) throw new Error('Unsupported backup format version ' + obj.format + '.');
  if (!obj.data || typeof obj.data !== 'object') throw new Error('Backup has no data section.');
  const warnings = [];
  if (obj.checksum) {
    if (checksumOf(obj.data) !== obj.checksum) throw new Error('The backup file is damaged or was edited: its checksum does not match. Nothing was restored.');
  } else warnings.push('This backup has no checksum (made by an older version), so damage cannot be detected.');

  const d = obj.data;
  const errors = [];
  const err = (m) => { if (errors.length < 12) errors.push(m); };
  const counts = {};
  const ids = {};
  for (const s of DATA_STORES) {
    const list = d[s] ?? [];
    if (!Array.isArray(list)) { err('Section “' + s + '” is not a list.'); continue; }
    ids[s] = new Set();
    for (const r of list) {
      if (!r || typeof r !== 'object' || !isStr(r.id)) { err('Section “' + s + '” has a record without an id.'); break; }
      if (ids[s].has(r.id)) err('Section “' + s + '” has a duplicate record (' + r.id + ').');
      ids[s].add(r.id);
    }
    counts[s] = list.length;
  }
  if (errors.length) throw new Error('Backup rejected:\n• ' + errors.join('\n• '));
  const uniqueBy = (list, key, label) => {
    const seen = new Set();
    for (const r of list) {
      const k = String(r[key] ?? '').toLowerCase();
      if (!k) { err(label + ' missing on a record.'); continue; }
      if (seen.has(k)) err('Duplicate ' + label + ' “' + r[key] + '”.');
      seen.add(k);
    }
  };

  const users = d.users || [];
  if (!users.some((u) => u.role === 'owner' && u.active && isStr(u.hash) && isStr(u.salt))) err('No active Owner account — restoring it would lock everyone out.');
  uniqueBy(users, 'username', 'User ID');

  const products = d.products || [];
  uniqueBy(products, 'sku', 'SKU');
  for (const p of products) if (!Number.isInteger(p.qty) || !isNum(p.costPrice ?? 0) || !isNum(p.sellingPrice ?? 0)) err('Product ' + (p.sku || p.id) + ' has an invalid quantity or price.');

  for (const m of d.stockMovements || []) {
    if (!ids.products.has(m.productId)) err('A stock movement points to a missing product.');
    if (!Number.isInteger(m.qtyChange)) err('A stock movement has an invalid quantity.');
  }

  const sales = d.sales || [];
  uniqueBy(sales, 'invoiceNo', 'invoice number');
  for (const s of sales) {
    if (!Array.isArray(s.items) || !s.items.length || !isNum(s.total) || s.total < 0 || !isDate(s.date)) err('Invoice ' + (s.invoiceNo || s.id) + ' is incomplete.');
    else if (s.items.some((i) => !Number.isInteger(i.qty) || i.qty < 1 || !isNum(i.unitPrice))) err('Invoice ' + s.invoiceNo + ' has an invalid line.');
    if (s.customerId && !ids.customers.has(s.customerId)) err('Invoice ' + s.invoiceNo + ' points to a missing customer.');
  }
  const purchases = d.purchases || [];
  uniqueBy(purchases, 'purchaseNo', 'purchase number');
  for (const p of purchases) {
    if (!Array.isArray(p.items) || !p.items.length || !isNum(p.total)) err('Purchase ' + (p.purchaseNo || p.id) + ' is incomplete.');
    if (!ids.suppliers.has(p.supplierId)) err('Purchase ' + p.purchaseNo + ' points to a missing supplier.');
  }
  for (const p of d.payments || []) {
    if (!isNum(p.amount) || p.amount <= 0 || !['cash', 'qr', 'bank'].includes(p.method) || !['in', 'out'].includes(p.direction) || !isDate(p.at)) err('Payment ' + (p.receiptNo || p.id) + ' is invalid.');
    if (p.refType === 'sale' && !ids.sales.has(p.refId)) err('Payment ' + p.receiptNo + ' points to a missing invoice.');
    if (p.refType === 'purchase' && !ids.purchases.has(p.refId)) err('Payment ' + p.receiptNo + ' points to a missing purchase.');
  }
  for (const r of d.returns || []) {
    if (!(r.kind === 'sale' ? ids.sales : ids.purchases)?.has(r.refId) || !isNum(r.amount)) err('Return ' + (r.returnNo || r.id) + ' is invalid or points to a missing bill.');
  }
  for (const e of d.expenses || []) if (!isNum(e.amount) || e.amount <= 0) err('Expense ' + (e.expenseNo || e.id) + ' has an invalid amount.');
  for (const c of d.customers || []) if (!isStr(c.name)) err('A customer has no name.');
  for (const s of d.suppliers || []) if (!isStr(s.name)) err('A supplier has no name.');
  if (errors.length) throw new Error('Backup rejected:\n• ' + errors.join('\n• '));

  const mismatched = stockIntegrity(products, d.stockMovements || []).filter((x) => !x.negative);
  if (mismatched.length) warnings.push(mismatched.length + ' product quantity(ies) in this backup do not match their stock history.');
  return { counts, warnings };
}

export async function restoreBackup(user, obj, label) {
  requirePerm(user, 'data.restore');
  const { counts } = validateBackup(obj);
  await createSnapshot('Before restoring ' + (label || 'backup'));
  // One transaction: clear + write everything. Any failure rolls back and leaves current data untouched.
  await runTx([...DATA_STORES, 'submissions'], 'readwrite', async (t) => {
    for (const s of DATA_STORES) {
      await t.clear(s);
      for (const r of obj.data[s] || []) await t.put(s, r);
    }
    await t.clear('submissions');
    await t.put('auditLog', {
      id: uid(), at: nowIso(), userId: user.id, userName: user.name, action: 'data.restore', entity: 'data', entityId: null,
      summary: 'Restored ' + (label || 'backup') + ' exported ' + obj.exportedAt
    });
  });
  // Verify what was written.
  const after = await readAll(DATA_STORES);
  const bad = DATA_STORES.filter((s) => s !== 'auditLog' && after[s].length !== counts[s]);
  if (bad.length) throw new Error('Restore check failed for: ' + bad.join(', ') + '. Restore the snapshot “Before restoring…” from Settings → Data Management.');
  return counts;
}

/* ---------- in-browser snapshots ---------- */
export async function createSnapshot(reason) {
  const backup = await exportAll();
  backup.checksum = checksumOf(backup.data);
  const snap = { id: uid(), at: backup.exportedAt, reason, counts: backup.counts, json: JSON.stringify(backup) };
  await runTx(['snapshots'], 'readwrite', async (t) => {
    await t.put('snapshots', snap);
    const all = (await t.getAll('snapshots')).sort((a, b) => (a.at < b.at ? 1 : -1));
    for (const old of all.slice(KEEP_SNAPSHOTS)) await t.del('snapshots', old.id);
  });
  return { id: snap.id, at: snap.at, reason, counts: snap.counts, size: snap.json.length };
}

export async function listSnapshots() {
  const all = await runTx(['snapshots'], 'readonly', (t) => t.getAll('snapshots'));
  return all.map(({ json, ...m }) => ({ ...m, size: json.length })).sort((a, b) => (a.at < b.at ? 1 : -1));
}

export async function getSnapshotBackup(id) {
  const s = await runTx(['snapshots'], 'readonly', (t) => t.get('snapshots', id));
  if (!s) throw new Error('Snapshot not found.');
  return JSON.parse(s.json);
}

export async function autoSnapshotIfDue() {
  const all = await listSnapshots();
  const last = all.find((s) => s.reason === 'Daily automatic');
  if (!last || Date.now() - Date.parse(last.at) > 20 * 3600 * 1000) return createSnapshot('Daily automatic');
  return null;
}

/* ---------- files ---------- */
export function downloadText(filename, text, mime = 'application/json') {
  const blob = new Blob([text], { type: mime + ';charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/* kheral-backup-2026-11-27_153012.json (Nepal time) */
export function backupFileName(iso) {
  const t = new Date(Date.parse(iso) + (5 * 60 + 45) * 60000).toISOString();
  return 'kheral-backup-' + t.slice(0, 10) + '_' + t.slice(11, 19).replace(/:/g, '') + '.json';
}

/* ---------- configuration & history ---------- */
export async function getBackupConfig() {
  return { ...DEFAULT_BACKUP_CONFIG, ...((await getLocal('backupConfig')) || {}) };
}

export async function setBackupConfig(user, cfg) {
  requirePerm(user, 'data.export');
  if (!SCHEDULES[cfg.schedule]) throw new Error('Choose a backup schedule.');
  const keep = Number(cfg.keep);
  if (!Number.isInteger(keep) || keep < 0 || keep > 365) throw new Error('Versions to keep must be a whole number from 0 (keep all) to 365.');
  const next = { schedule: cfg.schedule, keep };
  await setLocal('backupConfig', next);
  return next;
}

export async function getBackupHistory() { return (await getLocal('backupHistory')) || []; }

async function addHistory(entry) {
  const list = await getBackupHistory();
  await setLocal('backupHistory', [entry, ...list].slice(0, HISTORY_MAX));
}

/* ---------- folder (File System Access API) ---------- */
export const folderBackupSupported = () => typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

export async function chooseBackupFolder() {
  const dir = await window.showDirectoryPicker({ id: 'kheral-backups', mode: 'readwrite' });
  await setLocal('backupDir', dir);
  return dir.name;
}

export async function forgetBackupFolder() { await setLocal('backupDir', null); }

/* {state: 'none'|'granted'|'prompt'|'denied', name} */
export async function folderStatus() {
  const dir = await getLocal('backupDir');
  if (!dir) return { state: 'none' };
  let state = 'prompt';
  try { state = await dir.queryPermission({ mode: 'readwrite' }); } catch { state = 'denied'; }
  return { state, name: dir.name };
}

async function usableFolder(interactive) {
  const dir = await getLocal('backupDir');
  if (!dir) return { dir: null, reason: 'No backup folder chosen.' };
  let perm = 'denied';
  try {
    perm = await dir.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted' && interactive) perm = await dir.requestPermission({ mode: 'readwrite' });
  } catch (e) {
    return { dir: null, reason: 'The backup folder is no longer available (' + (e.message || e) + ').' };
  }
  return perm === 'granted' ? { dir } : { dir: null, reason: 'The browser needs your permission again to write to “' + dir.name + '”.' };
}

/* Orders backup file names newest first. "…_HHMMSS.json" < "…_HHMMSS-2.json" < "…_HHMMSS-3.json" (same second). */
function versionKey(name) {
  const m = /^(kheral-backup-\d{4}-\d{2}-\d{2})(?:_(\d{6})(?:-(\d+))?)?\.json$/.exec(name);
  if (!m) return name;
  return m[1] + '_' + (m[2] || '000000') + '_' + String(Number(m[3] || 1)).padStart(4, '0');
}
export function newestFirst(a, b) {
  const ka = versionKey(a), kb = versionKey(b);
  return ka < kb ? 1 : ka > kb ? -1 : 0;
}

async function pruneFolder(dir, keep) {
  if (!keep) return 0;
  const names = [];
  for await (const [name, h] of dir.entries()) if (h.kind === 'file' && FILE_RE.test(name)) names.push(name);
  names.sort(newestFirst);
  let removed = 0;
  for (const name of names.slice(keep)) { await dir.removeEntry(name); removed++; }
  return removed;
}

export async function listFolderBackups({ interactive = false } = {}) {
  const { dir, reason } = await usableFolder(interactive);
  if (!dir) throw new Error(reason);
  const out = [];
  for await (const [name, h] of dir.entries()) {
    if (h.kind !== 'file' || !FILE_RE.test(name)) continue;
    const f = await h.getFile();
    out.push({ name, size: f.size, modified: new Date(f.lastModified).toISOString() });
  }
  return out.sort((a, b) => newestFirst(a.name, b.name));
}

export async function readFolderBackup(name) {
  const { dir, reason } = await usableFolder(true);
  if (!dir) throw new Error(reason);
  const f = await (await dir.getFileHandle(name)).getFile();
  try { return JSON.parse(await f.text()); } catch { throw new Error('“' + name + '” is not valid JSON — the file is damaged.'); }
}

/* ---------- running a backup ---------- */

/* trigger: 'manual' | 'scheduled'. interactive = called from a button click (may ask for folder permission).
 * Returns the history entry. Never throws for destination problems — they are recorded and reported. */
export async function runBackup({ trigger = 'manual', interactive = false } = {}) {
  const cfg = await getBackupConfig();
  const entry = { id: uid(), at: nowIso(), trigger, status: 'failed', destination: null, fileName: null, size: 0, counts: null, error: null, note: null };
  let built;
  try {
    built = await buildBackup();
    entry.counts = built.obj.counts;
    entry.size = built.size;
  } catch (e) {
    entry.error = 'Could not read the database: ' + (e.message || e);
    await addHistory(entry);
    return entry;
  }
  const name = backupFileName(entry.at);

  const { dir, reason } = await usableFolder(interactive);
  if (dir) {
    try {
      // Never overwrite an existing version: two backups in the same second become …_HHMMSS-2.json, -3 …
      let fileName = name;
      for (let n = 2; await dir.getFileHandle(fileName).then(() => true, () => false); n++) fileName = name.replace(/\.json$/, '-' + n + '.json');
      const fh = await dir.getFileHandle(fileName, { create: true });
      const w = await fh.createWritable();
      await w.write(built.text);
      await w.close();
      const back = await (await fh.getFile()).text();
      if (back !== built.text) throw new Error('the saved file does not match (disk full or write interrupted)');
      const removed = await pruneFolder(dir, cfg.keep).catch(() => 0);
      Object.assign(entry, { status: 'success', destination: 'folder', fileName, folderName: dir.name, note: removed ? removed + ' older version(s) removed (keeping ' + cfg.keep + ')' : null });
      await setLocal('lastFolderBackupAt', entry.at);
      await addHistory(entry);
      return entry;
    } catch (e) {
      entry.error = 'Could not write to folder “' + dir.name + '”: ' + (e.message || e);
    }
  } else {
    entry.error = reason;
  }

  if (trigger === 'manual') {
    // Fallback for a button click: a one-off downloaded copy.
    try {
      downloadText(name, built.text);
      Object.assign(entry, { status: 'success', destination: 'download', fileName: name, note: (entry.error && (await getLocal('backupDir')) ? entry.error + ' Downloaded instead.' : 'Saved to your Downloads folder. Downloaded files are one-off copies — they are not updated automatically.'), error: null });
      await setLocal('lastDownloadAt', entry.at);
    } catch (e) {
      entry.error = 'Download failed: ' + (e.message || e);
    }
  } else {
    // Scheduled with no usable folder: keep a copy inside the browser so the day is not lost entirely.
    try {
      await createSnapshot('Automatic backup (saved in browser — no folder access)');
      Object.assign(entry, { status: 'partial', destination: 'browser', note: 'Saved inside this browser only. ' + entry.error });
    } catch (e) {
      entry.error = (entry.error ? entry.error + ' ' : '') + 'In-browser copy also failed: ' + (e.message || e);
    }
  }
  await addHistory(entry);
  return entry;
}

/* Is a scheduled backup due now? Pure — exported for tests. */
export function isBackupDue(cfg, history, now = Date.now()) {
  if (cfg.schedule === 'manual') return false;
  const last = history.find((h) => h.status !== 'failed');
  const lastFail = history.find((h) => h.status === 'failed' && h.trigger === 'scheduled');
  if (lastFail && now - Date.parse(lastFail.at) < 60 * 60 * 1000 && (!last || lastFail.at > last.at)) return false; // back off 1 h after a failure
  if (!last) return true;
  if (cfg.schedule === 'daily') return dayKey(last.at) < dayKey(new Date(now).toISOString());
  return now - Date.parse(last.at) >= 7 * 24 * 3600 * 1000;
}

/* Runs the scheduled backup if due. Uses a Web Lock so two open tabs do not both back up. */
export async function runScheduledBackupIfDue() {
  const go = async () => {
    const [cfg, history] = await Promise.all([getBackupConfig(), getBackupHistory()]);
    if (!isBackupDue(cfg, history)) return null;
    return runBackup({ trigger: 'scheduled', interactive: false });
  };
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request('kheral-backup', { ifAvailable: true }, (lock) => (lock ? go() : null));
  }
  return go();
}

/* Does backup need the owner's attention on the dashboard? Only for real problems — never routine status.
 * firstRecordAt: when the first product/sale was created (null if the shop has no records). Pure — exported for tests. */
export function backupAttention(d, { firstRecordAt = null, now = Date.now() } = {}) {
  if (d.lastAttempt?.status === 'failed') return { level: 'bad', text: 'The last backup failed.' };
  if (!firstRecordAt) return null;
  if (!d.lastDurable) {
    return (now - Date.parse(firstRecordAt)) / 86400000 > 3 ? { level: 'warn', text: 'Your shop records have not been backed up yet.' } : null;
  }
  const limit = Math.max(7, d.limitDays || 7);
  if (d.ageDays > limit) return { level: 'warn', text: 'No backup in the last ' + Math.floor(d.ageDays) + ' days.' };
  return null;
}

/* Everything the backup settings page needs to describe backup health. Pure — exported for tests. */
export function describeBackups(cfg, history, folder, now = Date.now()) {
  const lastDurable = history.find((h) => h.status === 'success');
  const lastAttempt = history[0] || null;
  const limitDays = cfg.schedule === 'weekly' ? 14 : cfg.schedule === 'daily' ? 2 : 7;
  const ageDays = lastDurable ? (now - Date.parse(lastDurable.at)) / 86400000 : null;
  const automatic = cfg.schedule !== 'manual';
  const folderReady = folder?.state === 'granted';
  let level = 'ok';
  if (!lastDurable || ageDays > limitDays) level = 'warn';
  if (lastAttempt?.status === 'failed') level = 'bad';
  return {
    level, automatic, folderReady, limitDays, needsPermission: folder?.state === 'prompt', folderName: folder?.name || null,
    lastDurable, lastAttempt, ageDays,
    mode: automatic ? SCHEDULES[cfg.schedule] + (folderReady ? ' to folder “' + folder.name + '”' : folder?.state === 'prompt' ? ' — paused until you allow folder access' : ' — no folder chosen, kept in browser only') : 'Off (manual only)'
  };
}

