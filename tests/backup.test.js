/* Tests for storage warnings, backup scheduling/status, backup validation and password rules. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { storageStatus } from '../src/lib/storageStatus.js';
import { backupAttention, backupFileName, checksumOf, describeBackups, isBackupDue, newestFirst, validateBackup } from '../src/db/backup.js';
import { isDefaultCredential, passwordProblem } from '../src/lib/defaults.js';

const MB = 1024 * 1024;
const GB = 1024 * MB;

test('storage: healthy usage gives no warning, regardless of persistence', () => {
  assert.equal(storageStatus({ usage: 5 * MB, quota: 50 * GB }).level, 'ok');
  assert.equal(storageStatus({ usage: 40 * GB, quota: 50 * GB }).level, 'ok'); // 80%
});

test('storage: warns at the configured threshold and is critical when nearly full', () => {
  assert.equal(storageStatus({ usage: 45.5 * GB, quota: 50 * GB }).level, 'warn'); // 91%
  assert.equal(storageStatus({ usage: 45.5 * GB, quota: 50 * GB }, 95).level, 'ok');
  assert.equal(storageStatus({ usage: 40 * GB, quota: 50 * GB }, 75).level, 'warn');
  assert.equal(storageStatus({ usage: 49 * GB, quota: 50 * GB }).level, 'critical'); // 98%
  assert.equal(storageStatus({ usage: 300 * MB, quota: 380 * MB }).level, 'warn'); // < 100 MB left
  assert.equal(storageStatus({ usage: 300 * MB, quota: 320 * MB }).level, 'critical'); // < 25 MB left
});

test('storage: unsupported or bogus estimates are "unknown", never "full"', () => {
  assert.equal(storageStatus(null).level, 'unknown');
  assert.equal(storageStatus({}).level, 'unknown');
  assert.equal(storageStatus({ usage: 10, quota: 0 }).level, 'unknown');
});

test('backup schedule: daily is due once per Nepal calendar day, weekly after 7 days, manual never', () => {
  const now = Date.parse('2026-11-27T06:00:00Z'); // 11:45 NPT
  const ok = (at) => [{ at, status: 'success', trigger: 'scheduled' }];
  assert.equal(isBackupDue({ schedule: 'daily' }, [], now), true);
  assert.equal(isBackupDue({ schedule: 'daily' }, ok('2026-11-27T01:00:00Z'), now), false);
  assert.equal(isBackupDue({ schedule: 'daily' }, ok('2026-11-26T17:00:00Z'), now), true); // 22:45 NPT yesterday
  assert.equal(isBackupDue({ schedule: 'weekly' }, ok('2026-11-22T06:00:00Z'), now), false);
  assert.equal(isBackupDue({ schedule: 'weekly' }, ok('2026-11-20T06:00:00Z'), now), true);
  assert.equal(isBackupDue({ schedule: 'manual' }, [], now), false);
  // A browser-only (partial) backup counts as today's run; a recent failure backs off for an hour.
  assert.equal(isBackupDue({ schedule: 'daily' }, [{ at: '2026-11-27T02:00:00Z', status: 'partial' }], now), false);
  assert.equal(isBackupDue({ schedule: 'daily' }, [{ at: '2026-11-27T05:30:00Z', status: 'failed', trigger: 'scheduled' }], now), false);
  assert.equal(isBackupDue({ schedule: 'daily' }, [{ at: '2026-11-27T04:00:00Z', status: 'failed', trigger: 'scheduled' }], now), true);
});

test('backup status: only real backup files count as the last successful backup', () => {
  const now = Date.parse('2026-11-27T06:00:00Z');
  const hist = [
    { at: '2026-11-27T05:00:00Z', status: 'partial', destination: 'browser' },
    { at: '2026-11-26T05:00:00Z', status: 'success', destination: 'folder', fileName: 'a.json' }
  ];
  const s = describeBackups({ schedule: 'daily' }, hist, { state: 'granted', name: 'USB' }, now);
  assert.equal(s.lastDurable.fileName, 'a.json');
  assert.equal(s.level, 'ok');
  assert.match(s.mode, /Daily to folder “USB”/);
  assert.equal(describeBackups({ schedule: 'daily' }, [], { state: 'none' }, now).level, 'warn');
  assert.equal(describeBackups({ schedule: 'weekly' }, [{ at: '2026-11-01T00:00:00Z', status: 'success' }], { state: 'none' }, now).level, 'warn');
  assert.equal(describeBackups({ schedule: 'daily' }, [{ at: '2026-11-27T05:59:00Z', status: 'failed', error: 'x' }, ...hist], { state: 'granted', name: 'USB' }, now).level, 'bad');
  assert.equal(describeBackups({ schedule: 'manual' }, [], { state: 'none' }, now).automatic, false);
  assert.match(describeBackups({ schedule: 'daily' }, [], { state: 'prompt', name: 'USB' }, now).mode, /paused/);
});

test('same-second versions sort after the base file (pruning keeps the newest)', () => {
  const names = ['kheral-backup-2026-11-27_161840.json', 'kheral-backup-2026-11-27_161840-2.json', 'kheral-backup-2026-11-27_161838.json', 'kheral-backup-2026-11-26.json', 'kheral-backup-2026-11-27_161840-10.json'];
  assert.deepEqual(names.sort(newestFirst), ['kheral-backup-2026-11-27_161840-10.json', 'kheral-backup-2026-11-27_161840-2.json', 'kheral-backup-2026-11-27_161840.json', 'kheral-backup-2026-11-27_161838.json', 'kheral-backup-2026-11-26.json']);
});

test('backup file names are versioned in Nepal time', () => {
  assert.equal(backupFileName('2026-11-27T09:15:30.000Z'), 'kheral-backup-2026-11-27_150030.json');
});

/* ---------- validation ---------- */
function goodBackup() {
  const data = {
    meta: [], auditLog: [],
    users: [{ id: 'u1', username: 'owner', role: 'owner', active: true, hash: 'h', salt: 's' }],
    products: [{ id: 'p1', sku: 'TY-0001', qty: 2, costPrice: 100, sellingPrice: 150 }],
    stockMovements: [{ id: 'm1', productId: 'p1', qtyChange: 3 }, { id: 'm2', productId: 'p1', qtyChange: -1 }],
    customers: [{ id: 'c1', name: 'Ram' }],
    suppliers: [{ id: 's1', name: 'Everest' }],
    sales: [{ id: 'S1', invoiceNo: 'KI-0001', date: '2026-11-27T05:00:00Z', customerId: 'c1', items: [{ qty: 1, unitPrice: 150 }], total: 150 }],
    purchases: [{ id: 'P1', purchaseNo: 'PO-0001', supplierId: 's1', items: [{ qty: 3 }], total: 300 }],
    payments: [{ id: 'pay1', receiptNo: 'PMT-1', amount: 150, method: 'cash', direction: 'in', refType: 'sale', refId: 'S1', at: '2026-11-27T05:00:00Z' }],
    returns: [],
    expenses: [{ id: 'e1', amount: 50 }]
  };
  return { app: 'kheral-impourium', format: 1, exportedAt: '2026-11-27T05:00:00Z', data, checksum: checksumOf(data) };
}
const reject = (obj, re) => assert.throws(() => validateBackup(obj), re);

test('validation accepts a good backup and includes every business record type', () => {
  const r = validateBackup(goodBackup());
  assert.deepEqual(r.warnings, []);
  for (const k of ['products', 'stockMovements', 'sales', 'purchases', 'payments', 'customers', 'suppliers', 'expenses', 'returns', 'users', 'meta', 'auditLog']) assert.ok(k in r.counts, k);
});

test('validation rejects edited/corrupted files via checksum', () => {
  const b = goodBackup();
  b.data.payments[0].amount = 99999; // tampered after export
  reject(b, /checksum does not match/);
});

test('validation rejects wrong files, duplicates and broken links', () => {
  reject(null, /not a backup/);
  reject({ app: 'other' }, /not a Kheral Impourium backup/);
  const strip = (b) => { delete b.checksum; return b; };
  let b = strip(goodBackup()); b.data.sales.push({ ...b.data.sales[0], id: 'S2' }); reject(b, /Duplicate invoice number/);
  b = strip(goodBackup()); b.data.products.push({ ...b.data.products[0] }); reject(b, /duplicate record/);
  b = strip(goodBackup()); b.data.payments[0].refId = 'missing'; reject(b, /missing invoice/);
  b = strip(goodBackup()); b.data.stockMovements[0].productId = 'nope'; reject(b, /missing product/);
  b = strip(goodBackup()); b.data.users[0].active = false; reject(b, /No active Owner/);
  b = strip(goodBackup()); b.data.payments[0].method = 'credit'; reject(b, /invalid/);
  b = strip(goodBackup()); b.data.products = 'oops'; reject(b, /not a list/);
});

test('validation warns (not rejects) for old files without a checksum and stock mismatches', () => {
  const b = goodBackup();
  delete b.checksum;
  b.data.products[0].qty = 9;
  const r = validateBackup(b);
  assert.equal(r.warnings.length, 2);
});

test('password rules and default-password detection', () => {
  assert.match(passwordProblem('short1'), /at least 8/);
  assert.match(passwordProblem('onlyletters'), /letter and one number/);
  assert.match(passwordProblem('12345678'), /letter and one number/);
  assert.match(passwordProblem('ram.sales99', 'ram.sales'), /User ID/);
  assert.equal(passwordProblem('Tyres2026!'), '');
  assert.equal(isDefaultCredential('prabhupada108', 'srillaprabhupada'), true);
  assert.equal(isDefaultCredential('prabhupada108', 'Tyres2026!'), false);
  assert.equal(isDefaultCredential('someone', 'srillaprabhupada'), false);
});

test('dashboard backup alert only for real problems', () => {
  const now = Date.parse('2026-11-27T06:00:00Z');
  const d = (hist, folder = { state: 'granted', name: 'USB' }, cfg = { schedule: 'daily' }) => describeBackups(cfg, hist, folder, now);
  const recent = [{ at: '2026-11-27T01:00:00Z', status: 'success', destination: 'folder' }];
  assert.equal(backupAttention(d(recent), { firstRecordAt: '2026-01-01T00:00:00Z', now }), null, 'healthy → nothing');
  assert.equal(backupAttention(d([{ at: '2026-11-25T01:00:00Z', status: 'success' }]), { firstRecordAt: '2026-01-01T00:00:00Z', now }), null, '2 days old (routine) → nothing');
  assert.equal(backupAttention(d([], { state: 'none' }), { firstRecordAt: null, now }), null, 'empty shop → nothing');
  assert.equal(backupAttention(d([], { state: 'none' }), { firstRecordAt: '2026-11-26T00:00:00Z', now }), null, 'new shop, first days → nothing');
  assert.match(backupAttention(d([], { state: 'none' }), { firstRecordAt: '2026-11-01T00:00:00Z', now }).text, /not been backed up/);
  assert.match(backupAttention(d([{ at: '2026-11-10T00:00:00Z', status: 'success' }]), { firstRecordAt: '2026-01-01T00:00:00Z', now }).text, /No backup in the last 17 days/);
  const failed = backupAttention(d([{ at: '2026-11-27T05:00:00Z', status: 'failed', error: 'x' }, ...recent]), { firstRecordAt: '2026-01-01T00:00:00Z', now });
  assert.equal(failed.level, 'bad');
  assert.match(failed.text, /failed/);
});
