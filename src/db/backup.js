/* Backups, snapshots and restore.
 *
 *  - Snapshots: full copies kept INSIDE this browser's database (last 14),
 *    taken automatically once a day and before every restore. They undo
 *    accidental changes, but are lost if the browser's site data is wiped.
 *  - Backup files: full JSON exports downloaded to the computer, or written
 *    automatically to a chosen folder (Chrome / Edge). These survive a wiped
 *    browser and can be copied to a USB drive or cloud folder. */
import { DATA_STORES, DB_VERSION, readAll, runTx } from './idb.js';
import { requirePerm } from '../lib/permissions.js';
import { nowIso, todayKey, uid } from '../lib/utils.js';

export const BACKUP_APP = 'kheral-impourium';
export const BACKUP_FORMAT = 1;
const KEEP_SNAPSHOTS = 14;

export async function exportAll() {
  const data = await readAll(DATA_STORES);
  return {
    app: BACKUP_APP, format: BACKUP_FORMAT, schema: DB_VERSION, exportedAt: nowIso(),
    counts: Object.fromEntries(DATA_STORES.map((s) => [s, data[s].length])),
    data
  };
}

/* Throws with a readable message if the file is not a usable backup. */
export function validateBackup(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('This file is not a backup (not JSON data).');
  if (obj.app !== BACKUP_APP) throw new Error('This file is not a Kheral Impourium backup.');
  if (obj.format !== BACKUP_FORMAT) throw new Error('Unsupported backup format version ' + obj.format + '.');
  if (!obj.data || typeof obj.data !== 'object') throw new Error('Backup has no data section.');
  const counts = {};
  for (const s of DATA_STORES) {
    const list = obj.data[s] ?? [];
    if (!Array.isArray(list)) throw new Error('Backup section “' + s + '” is damaged.');
    const ids = new Set();
    for (const r of list) {
      if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id) throw new Error('Backup section “' + s + '” has a record without an id.');
      if (ids.has(r.id)) throw new Error('Backup section “' + s + '” has duplicate records (' + r.id + ').');
      ids.add(r.id);
    }
    counts[s] = list.length;
  }
  if (!obj.data.users?.some((u) => u.role === 'owner' && u.active)) throw new Error('Backup has no active Owner account — restoring it would lock everyone out.');
  for (const p of obj.data.products || []) if (typeof p.qty !== 'number') throw new Error('A product in the backup has no quantity.');
  return counts;
}

async function writeEverything(data, auditEntry) {
  await runTx([...DATA_STORES, 'submissions'], 'readwrite', async (t) => {
    for (const s of DATA_STORES) {
      await t.clear(s);
      for (const r of data[s] || []) await t.put(s, r);
    }
    await t.clear('submissions');
    if (auditEntry) await t.put('auditLog', auditEntry);
  });
}

export async function restoreBackup(user, obj, label) {
  requirePerm(user, 'data.restore');
  validateBackup(obj);
  await createSnapshot('Before restoring ' + (label || 'backup'));
  await writeEverything(obj.data, {
    id: uid(), at: nowIso(), userId: user.id, userName: user.name, action: 'data.restore', entity: 'data', entityId: null,
    summary: 'Restored ' + (label || 'backup') + ' exported ' + obj.exportedAt
  });
}

/* ---------- in-browser snapshots ---------- */
export async function createSnapshot(reason) {
  const backup = await exportAll();
  const snap = { id: uid(), at: backup.exportedAt, reason, counts: backup.counts, json: JSON.stringify(backup) };
  await runTx(['snapshots'], 'readwrite', async (t) => {
    await t.put('snapshots', snap);
    const all = (await t.getAll('snapshots')).sort((a, b) => (a.at < b.at ? 1 : -1));
    for (const old of all.slice(KEEP_SNAPSHOTS)) await t.del('snapshots', old.id);
  });
  return { id: snap.id, at: snap.at, reason, counts: snap.counts };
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

/* ---------- this-device settings ---------- */
export const getLocal = (key) => runTx(['local'], 'readonly', (t) => t.get('local', key)).then((r) => r?.value ?? null);
export const setLocal = (key, value) => runTx(['local'], 'readwrite', (t) => t.put('local', { id: key, value }));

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
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function downloadBackup() {
  const b = await exportAll();
  downloadText('kheral-backup-' + todayKey() + '-' + b.exportedAt.slice(11, 19).replace(/:/g, '') + '.json', JSON.stringify(b, null, 1));
  await setLocal('lastDownloadAt', nowIso());
  return b;
}

/* ---------- automatic backup to a folder (File System Access API: Chrome / Edge desktop) ---------- */
export const folderBackupSupported = () => typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

export async function chooseBackupFolder() {
  const dir = await window.showDirectoryPicker({ id: 'kheral-backups', mode: 'readwrite' });
  await setLocal('backupDir', dir);
  await writeFolderBackup({ interactive: true });
  return dir.name;
}

export async function forgetBackupFolder() { await setLocal('backupDir', null); }

/* Returns {state: 'none'|'granted'|'prompt'|'denied', name, lastAt}. */
export async function folderStatus() {
  const dir = await getLocal('backupDir');
  const lastAt = await getLocal('lastFolderBackupAt');
  if (!dir) return { state: 'none', lastAt };
  let state = 'prompt';
  try { state = await dir.queryPermission({ mode: 'readwrite' }); } catch { state = 'denied'; }
  return { state, name: dir.name, lastAt };
}

/* Writes today's backup file (overwriting today's earlier one). Silent no-op if no folder or no permission. */
export async function writeFolderBackup({ interactive = false } = {}) {
  const dir = await getLocal('backupDir');
  if (!dir) return false;
  let perm = await dir.queryPermission({ mode: 'readwrite' });
  if (perm !== 'granted' && interactive) perm = await dir.requestPermission({ mode: 'readwrite' });
  if (perm !== 'granted') return false;
  const b = await exportAll();
  const fh = await dir.getFileHandle('kheral-backup-' + todayKey() + '.json', { create: true });
  const w = await fh.createWritable();
  await w.write(JSON.stringify(b, null, 1));
  await w.close();
  await setLocal('lastFolderBackupAt', nowIso());
  return true;
}
