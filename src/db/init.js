/* Opens the database and performs one-time setup:
 *  - creates the first Owner account (same credentials as the previous login),
 *  - imports data from the previous localStorage version (once; the old copy is left untouched),
 *  - stores default shop settings,
 *  - takes a daily automatic snapshot. */
import { getDB, requestPersistence, runTx } from './idb.js';
import { autoSnapshotIfDue } from './backup.js';
import { DEFAULT_SETTINGS } from './services.js';
import { clean, norm, nowIso, plural, round2, uid } from '../lib/utils.js';

/* Salt + hash of the original owner login (prabhupada108). The password itself is not in the code. */
const OWNER_BOOTSTRAP = {
  username: 'prabhupada108',
  salt: 'kheral-impourium::auth::v1',
  hash: 'c9180b2b5ac7dd0158c4df551e7a9156fb75fb7fd0c72241e099b3e1844a96f7'
};
const LEGACY_KEYS = { stock: 'kheral_stock_v1', sales: 'kheral_sales_v1', billNo: 'kheral_billno_v1' };
const SYSTEM = { id: 'system', name: 'System (data import)' };

function readLegacy() {
  try {
    const parse = (k) => { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; };
    const stock = parse(LEGACY_KEYS.stock);
    const sales = parse(LEGACY_KEYS.sales);
    const billNo = parse(LEGACY_KEYS.billNo);
    const ok = Array.isArray(stock) || Array.isArray(sales);
    return ok ? { stock: Array.isArray(stock) ? stock : [], sales: Array.isArray(sales) ? sales : [], billNo: Number(billNo) || 0 } : null;
  } catch {
    return null;
  }
}

/* Converts the old records. Old sales did NOT reduce stock, so no stock movements are created for them. */
export function convertLegacy(legacy, minStock) {
  const at = nowIso();
  const products = [];
  const movements = [];
  let skuN = 0;
  for (const t of legacy.stock) {
    if (!t || !clean(t.size)) continue;
    skuN++;
    const qty = Math.max(0, Math.floor(Number(t.qty) || 0));
    const p = {
      id: uid(), sku: 'TY-' + String(skuN).padStart(4, '0'), name: '', size: clean(t.size), brand: clean(t.brand), rack: clean(t.rack),
      category: 'Tyre', vehicleType: '', costPrice: 0, sellingPrice: 0, minStock, warranty: '', supplierId: null, notes: '',
      qty, archived: false, createdAt: t.addedAt || at, updatedAt: at, createdBy: SYSTEM.id, legacyId: t.id || null
    };
    products.push(p);
    if (qty > 0) {
      movements.push({
        id: uid(), productId: p.id, type: 'opening', qtyChange: qty, qtyAfter: qty, refType: null, refId: null, refNo: null,
        note: 'Opening stock imported from the previous version', at: p.createdAt, createdAt: at, userId: SYSTEM.id, userName: SYSTEM.name
      });
    }
  }

  const customers = new Map();
  const sales = [];
  const payments = [];
  let maxBill = legacy.billNo || 0;
  let payN = 0;
  for (const s of legacy.sales) {
    if (!s || !Array.isArray(s.items)) continue;
    const cname = clean(s.customer) || 'Walk-in Customer';
    const key = norm(cname);
    if (!customers.has(key)) {
      customers.set(key, { id: uid(), name: cname, phone: '', address: '', vehicle: '', notes: 'Imported from the previous version', archived: false, createdAt: s.date || at, updatedAt: at, createdBy: SYSTEM.id });
    }
    const c = customers.get(key);
    const m = /(\d+)$/.exec(s.billNo || '');
    if (m) maxBill = Math.max(maxBill, Number(m[1]));
    const items = s.items.map((i) => ({ productId: null, sku: '', name: clean(i.name), qty: Math.max(1, Math.floor(Number(i.qty) || 1)), unitPrice: round2(Number(i.unit) || 0), unitCost: 0 }));
    const sale = {
      id: uid(), invoiceNo: s.billNo || 'KI-OLD-' + sales.length, date: s.date || at, createdAt: s.date || at, createdBy: SYSTEM.id, createdByName: SYSTEM.name,
      customerId: c.id, customerName: c.name, customerPhone: '', items,
      subtotal: round2(s.subtotal), discountType: 'pct', discountValue: Number(s.discountPct) || 0, discount: round2(s.discount), total: round2(s.total),
      notes: 'Imported from the previous version (sale did not change stock).', status: 'active', revisions: [], legacy: true
    };
    sales.push(sale);
    if (s.status === 'paid') {
      payN++;
      payments.push({
        id: uid(), receiptNo: 'PMT-' + String(payN).padStart(5, '0'), groupId: null, direction: 'in', refType: 'sale', refId: sale.id, refNo: sale.invoiceNo,
        partyType: 'customer', partyId: c.id, partyName: c.name, method: s.method === 'online' ? 'bank' : 'cash', amount: sale.total,
        reference: '', note: s.method === 'online' ? 'Imported: previously recorded as “Online / Bank”' : 'Imported from the previous version',
        at: s.paidAt || sale.date, createdAt: at, createdBy: SYSTEM.id, createdByName: SYSTEM.name, voided: false
      });
    }
  }
  return { products, movements, customers: [...customers.values()], sales, payments, counters: { invoice: maxBill, sku: skuN, payment: payN } };
}

export async function initDatabase() {
  await getDB();
  const persistence = await requestPersistence();
  const legacy = readLegacy();

  const setup = await runTx(['meta', 'users', 'products', 'stockMovements', 'customers', 'sales', 'payments', 'auditLog', 'snapshots'], 'readwrite', async (t) => {
    const out = { createdOwner: false, migrated: null };
    if (!(await t.get('meta', 'settings'))) await t.put('meta', { id: 'settings', ...DEFAULT_SETTINGS });

    if ((await t.count('users')) === 0) {
      await t.put('users', { id: uid(), username: OWNER_BOOTSTRAP.username, name: 'Owner', role: 'owner', salt: OWNER_BOOTSTRAP.salt, hash: OWNER_BOOTSTRAP.hash, active: true, createdAt: nowIso(), bootstrap: true, defaultPassword: true });
      out.createdOwner = true;
    }

    if (!(await t.get('meta', 'migration:legacy'))) {
      if (legacy && (legacy.stock.length || legacy.sales.length)) {
        // Keep an exact copy of the old data inside the database as well.
        await t.put('snapshots', { id: uid(), at: nowIso(), reason: 'Original data from previous version (before import)', counts: { products: legacy.stock.length, sales: legacy.sales.length }, json: JSON.stringify({ legacyLocalStorage: legacy }) });
        const c = convertLegacy(legacy, DEFAULT_SETTINGS.defaultMinStock);
        for (const p of c.products) await t.put('products', p);
        for (const m of c.movements) await t.put('stockMovements', m);
        for (const x of c.customers) await t.put('customers', x);
        for (const s of c.sales) await t.put('sales', s);
        for (const p of c.payments) await t.put('payments', p);
        for (const [name, value] of Object.entries(c.counters)) await t.put('meta', { id: 'counter:' + name, value });
        const summary = 'Imported ' + plural(c.products.length, 'product') + ', ' + plural(c.sales.length, 'sale') + ', ' + plural(c.customers.length, 'customer') + ' and ' + plural(c.payments.length, 'payment') + ' from the previous version';
        await t.put('auditLog', { id: uid(), at: nowIso(), userId: SYSTEM.id, userName: SYSTEM.name, action: 'data.migrate', entity: 'data', entityId: null, summary });
        out.migrated = summary;
      }
      await t.put('meta', { id: 'migration:legacy', at: nowIso(), imported: !!out.migrated });
    }
    return out;
  });

  let snapshotError = null;
  try { await autoSnapshotIfDue(); } catch (e) { snapshotError = e.message; }
  return { persistence, ...setup, snapshotError };
}
