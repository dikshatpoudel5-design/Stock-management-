/* Business operations. Each exported function:
 *  1. checks the acting user's permission,
 *  2. validates input,
 *  3. runs as ONE atomic IndexedDB transaction (all-or-nothing),
 *  4. records stock movements for every quantity change (never a silent overwrite),
 *  5. writes an audit-log entry naming the user.
 * Business history is never hard-deleted: products are archived, invoices and
 * purchases are cancelled (stock reversed), payments and expenses are voided. */
import { runTx } from './idb.js';
import { AppError, requirePerm, can } from '../lib/permissions.js';
import { buildLedger, billTotals, effectiveUnitPrice, allocate, openDocsOf } from '../lib/ledger.js';
import { clean, norm, normPhone, nowIso, productLabel, round2, seqNo, uid, money } from '../lib/utils.js';
import { hashPassword, randomSalt, safeEqual } from '../lib/hash.js';
import { isDefaultCredential, passwordProblem } from '../lib/defaults.js';

const fail = (msg) => { throw new AppError(msg); };
const METHODS = ['cash', 'qr', 'bank'];

/* ---------- small validators ---------- */
function text(v, label, { required = false, max = 200 } = {}) {
  const s = clean(v);
  if (required && !s) fail(label + ' is required.');
  if (s.length > max) fail(label + ' is too long (max ' + max + ' characters).');
  return s;
}
function amount(v, label, { min = 0, allowZero = true } = {}) {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, ''));
  if (!Number.isFinite(n)) fail(label + ' must be a number.');
  if (n < min || (!allowZero && n === 0)) fail(label + ' must be ' + (allowZero ? 'at least ' + min : 'more than ' + min) + '.');
  if (n > 1e9) fail(label + ' is too large.');
  return round2(n);
}
function intQty(v, label, { min = 1 } = {}) {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').trim());
  if (!Number.isInteger(n) || n < min) fail(label + ' must be a whole number of at least ' + min + '.');
  if (n > 1e6) fail(label + ' is too large.');
  return n;
}
function when(v, label = 'Date') {
  if (!v) return nowIso();
  const t = Date.parse(v);
  if (Number.isNaN(t)) fail(label + ' is not a valid date.');
  if (t > Date.now() + 36 * 3600 * 1000) fail(label + ' cannot be in the future.');
  if (t < Date.parse('2000-01-01')) fail(label + ' is too far in the past.');
  return new Date(t).toISOString();
}
function phone(v, { required = false } = {}) {
  const p = normPhone(v);
  if (required && !p) fail('Phone number is required.');
  if (p && (p.replace('+', '').length < 7 || p.replace('+', '').length > 15)) fail('Phone number looks invalid (7–15 digits).');
  return p;
}
function method(v) {
  if (!METHODS.includes(v)) fail('Choose a payment method: Cash, QR or Bank.');
  return v;
}

/* ---------- transaction helpers ---------- */
async function nextSeq(t, name) {
  const key = 'counter:' + name;
  const c = (await t.get('meta', key)) || { id: key, value: 0 };
  c.value += 1;
  await t.put('meta', c);
  return c.value;
}

async function claimSubmission(t, submitId) {
  if (!submitId) return;
  if (await t.get('submissions', submitId)) throw new AppError('This was already saved (duplicate submit ignored).', 'duplicate');
  await t.put('submissions', { id: submitId, at: nowIso() });
}

function audit(t, user, action, entity, entityId, summary, details) {
  return t.put('auditLog', {
    id: uid(), at: nowIso(), userId: user?.id || null, userName: user?.name || user?.username || 'system',
    action, entity, entityId: entityId || null, summary, details: details || null
  });
}

async function moveStock(t, user, product, qtyChange, type, ref, note, at) {
  if (!qtyChange) return;
  const after = product.qty + qtyChange;
  if (after < 0) fail('Not enough stock for ' + productLabel(product) + ': ' + product.qty + ' available, ' + -qtyChange + ' needed.');
  product.qty = after;
  product.updatedAt = nowIso();
  await t.put('products', product);
  await t.put('stockMovements', {
    id: uid(), productId: product.id, type, qtyChange, qtyAfter: after,
    refType: ref?.type || null, refId: ref?.id || null, refNo: ref?.no || null,
    note: note || '', at: at || nowIso(), createdAt: nowIso(), userId: user.id, userName: user.name
  });
}

async function getOr(t, store, id, what) {
  const x = id ? await t.get(store, id) : null;
  if (!x) fail(what + ' not found. It may have been changed in another tab — refresh and try again.');
  return x;
}

async function docState(t, kind, doc) {
  const payments = await t.byIndex('payments', 'refId', doc.id);
  const returns = await t.byIndex('returns', 'refId', doc.id);
  const L = buildLedger(kind === 'sale' ? { sales: [doc], payments, returns } : { purchases: [doc], payments, returns });
  return (kind === 'sale' ? L.saleViews : L.purchaseViews).get(doc.id);
}

async function checkDuplicatePayment(t, p, confirmDuplicate) {
  const all = await t.getAll('payments');
  const live = all.filter((x) => !x.voided);
  if (p.reference) {
    const r = norm(p.reference);
    const hit = live.find((x) => x.method === p.method && norm(x.reference) === r);
    if (hit) throw new AppError('Reference “' + p.reference + '” is already recorded on payment ' + hit.receiptNo + ' (' + money(hit.amount) + '). Duplicate not saved.', 'duplicate');
  }
  if (!confirmDuplicate && p.refId) {
    const recent = live.find((x) => x.refId === p.refId && x.method === p.method && x.direction === p.direction &&
      x.amount === p.amount && Math.abs(Date.parse(x.createdAt) - Date.now()) < 3 * 60 * 1000);
    if (recent) throw new AppError('An identical ' + money(p.amount) + ' ' + p.method + ' payment was recorded on this bill a moment ago (' + recent.receiptNo + '). Save again only if this is really a second payment.', 'maybe_duplicate');
  }
}

async function writePayment(t, user, p) {
  const rec = {
    id: uid(), receiptNo: p.receiptNo, groupId: p.groupId || null,
    direction: p.direction, refType: p.refType || null, refId: p.refId || null, refNo: p.refNo || null,
    partyType: p.partyType || null, partyId: p.partyId || null, partyName: p.partyName || '',
    method: p.method, amount: p.amount, reference: p.reference || '', note: p.note || '',
    at: p.at, createdAt: nowIso(), createdBy: user.id, createdByName: user.name, voided: false
  };
  await t.put('payments', rec);
  return rec;
}

function normalisePayments(list, total, label = 'Payments') {
  const out = [];
  for (const [i, p] of (list || []).entries()) {
    const amt = Number(p.amount) || 0;
    if (!amt) continue;
    out.push({ method: method(p.method), amount: amount(p.amount, 'Payment ' + (i + 1) + ' amount', { allowZero: false }), reference: text(p.reference, 'Payment reference', { max: 80 }) });
  }
  const paid = round2(out.reduce((a, p) => a + p.amount, 0));
  if (paid > total) fail(label + ' (' + money(paid) + ') are more than the bill total (' + money(total) + ').');
  const refs = out.filter((p) => p.reference).map((p) => p.method + ':' + norm(p.reference));
  if (new Set(refs).size !== refs.length) fail('The same payment reference is entered twice.');
  return { list: out, paid };
}

/* ======================= PRODUCTS & STOCK ======================= */

function productFields(input, user) {
  const viewCost = can(user, 'products.viewCost');
  const p = {
    name: text(input.name, 'Product name', { max: 120 }),
    brand: text(input.brand, 'Brand', { max: 60 }),
    size: text(input.size, 'Tyre size', { max: 60 }),
    category: text(input.category, 'Category', { max: 60 }) || 'Tyre',
    vehicleType: text(input.vehicleType, 'Vehicle type', { max: 60 }),
    rack: text(input.rack, 'Rack / location', { max: 60 }),
    warranty: text(input.warranty, 'Warranty', { max: 120 }),
    supplierId: input.supplierId || null,
    sellingPrice: amount(input.sellingPrice || 0, 'Selling price'),
    minStock: intQty(input.minStock === '' || input.minStock == null ? 0 : input.minStock, 'Minimum stock level', { min: 0 }),
    notes: text(input.notes, 'Notes', { max: 500 })
  };
  if (viewCost) p.costPrice = amount(input.costPrice || 0, 'Purchase price');
  if (!p.size && !p.name) fail('Enter the tyre size or a product name.');
  return p;
}

async function assertNoDuplicateProduct(t, p, exceptId) {
  const all = await t.getAll('products');
  const key = (x) => [x.name, x.brand, x.size, x.rack].map(norm).join('|');
  const k = key(p);
  const dup = all.find((x) => x.id !== exceptId && key(x) === k);
  if (dup) fail('This product already exists (' + dup.sku + (dup.archived ? ', archived' : '') + '). Edit that product or use Stock In instead of adding a duplicate.');
  if (p.sku) {
    const s = all.find((x) => x.id !== exceptId && norm(x.sku) === norm(p.sku));
    if (s) fail('SKU / product code ' + p.sku + ' is already used by ' + productLabel(s) + '.');
  }
}

export function createProduct(user, input) {
  requirePerm(user, 'products.edit');
  const f = productFields(input, user);
  const sku = text(input.sku, 'SKU', { max: 40 }).toUpperCase();
  const opening = input.openingQty === '' || input.openingQty == null ? 0 : intQty(input.openingQty, 'Opening stock', { min: 0 });
  return runTx(['products', 'stockMovements', 'meta', 'suppliers', 'auditLog', 'submissions'], 'readwrite', async (t) => {
    await claimSubmission(t, input.submitId);
    if (f.supplierId) await getOr(t, 'suppliers', f.supplierId, 'Supplier');
    const p = { id: uid(), ...f, costPrice: f.costPrice || 0, sku, qty: 0, archived: false, createdAt: nowIso(), updatedAt: nowIso(), createdBy: user.id };
    await assertNoDuplicateProduct(t, p);
    if (!p.sku) {
      const used = new Set((await t.getAll('products')).map((x) => norm(x.sku)));
      do p.sku = seqNo('TY', await nextSeq(t, 'sku')); while (used.has(norm(p.sku)));
    }
    await t.put('products', p);
    if (opening > 0) await moveStock(t, user, p, opening, 'opening', null, 'Opening stock');
    await audit(t, user, 'product.create', 'product', p.id, 'Added product ' + p.sku + ' ' + productLabel(p) + (opening ? ' with opening stock ' + opening : ''));
    return p;
  });
}

export function updateProduct(user, id, input) {
  requirePerm(user, 'products.edit');
  const f = productFields(input, user);
  const sku = text(input.sku, 'SKU', { max: 40 }).toUpperCase();
  if (!sku) fail('SKU / product code is required.');
  return runTx(['products', 'suppliers', 'auditLog'], 'readwrite', async (t) => {
    const p = await getOr(t, 'products', id, 'Product');
    if (f.supplierId) await getOr(t, 'suppliers', f.supplierId, 'Supplier');
    const before = { ...p };
    Object.assign(p, f, { sku, updatedAt: nowIso() });
    await assertNoDuplicateProduct(t, p, id);
    await t.put('products', p);
    const changed = Object.keys(f).concat('sku').filter((k) => String(before[k] ?? '') !== String(p[k] ?? ''));
    await audit(t, user, 'product.update', 'product', id, 'Edited ' + p.sku + ': ' + (changed.join(', ') || 'no changes'),
      { before: Object.fromEntries(changed.map((k) => [k, before[k]])), after: Object.fromEntries(changed.map((k) => [k, p[k]])) });
    return p;
  });
}

export function setProductArchived(user, id, archived) {
  requirePerm(user, 'products.edit');
  return runTx(['products', 'auditLog'], 'readwrite', async (t) => {
    const p = await getOr(t, 'products', id, 'Product');
    p.archived = !!archived;
    p.updatedAt = nowIso();
    await t.put('products', p);
    await audit(t, user, archived ? 'product.archive' : 'product.restore', 'product', id, (archived ? 'Archived ' : 'Restored ') + p.sku + ' ' + productLabel(p));
    return p;
  });
}

export const ADJUST_REASONS = ['Count correction', 'Damaged', 'Lost / theft', 'Found / extra', 'Warranty replacement', 'Other'];

export function adjustStock(user, { productId, qtyChange, reason, note, submitId }) {
  requirePerm(user, 'stock.adjust');
  const change = Number(qtyChange);
  if (!Number.isInteger(change) || change === 0) fail('Enter a whole-number change other than 0 (e.g. -2 or 5).');
  if (Math.abs(change) > 1e5) fail('Change is too large.');
  if (!ADJUST_REASONS.includes(reason)) fail('Choose a reason for the adjustment.');
  const n = text(note, 'Note', { max: 300 });
  if (reason === 'Other' && !n) fail('Add a note explaining the adjustment.');
  return runTx(['products', 'stockMovements', 'auditLog', 'submissions'], 'readwrite', async (t) => {
    await claimSubmission(t, submitId);
    const p = await getOr(t, 'products', productId, 'Product');
    const before = p.qty;
    await moveStock(t, user, p, change, 'adjustment', null, reason + (n ? ' — ' + n : ''));
    await audit(t, user, 'stock.adjust', 'product', p.id, 'Stock adjustment ' + p.sku + ': ' + before + ' → ' + p.qty + ' (' + reason + ')');
    return p;
  });
}

/* ======================= CUSTOMERS & SUPPLIERS ======================= */

function customerFields(input) {
  return {
    name: text(input.name, 'Customer name', { required: true, max: 100 }),
    phone: phone(input.phone),
    address: text(input.address, 'Address', { max: 200 }),
    vehicle: text(input.vehicle, 'Vehicle details', { max: 120 }),
    notes: text(input.notes, 'Notes', { max: 500 })
  };
}

async function assertUniquePhone(t, ph, exceptId) {
  if (!ph) return;
  const hits = (await t.byIndex('customers', 'phone', ph)).filter((c) => c.id !== exceptId);
  if (hits.length) fail('Phone ' + ph + ' already belongs to customer “' + hits[0].name + '”.');
}

async function insertCustomer(t, user, f) {
  await assertUniquePhone(t, f.phone);
  const c = { id: uid(), ...f, archived: false, createdAt: nowIso(), updatedAt: nowIso(), createdBy: user.id };
  await t.put('customers', c);
  await audit(t, user, 'customer.create', 'customer', c.id, 'Added customer ' + c.name + (c.phone ? ' (' + c.phone + ')' : ''));
  return c;
}

export function createCustomer(user, input) {
  requirePerm(user, 'customers.edit');
  const f = customerFields(input);
  return runTx(['customers', 'auditLog', 'submissions'], 'readwrite', async (t) => {
    await claimSubmission(t, input.submitId);
    return insertCustomer(t, user, f);
  });
}

export function updateCustomer(user, id, input) {
  requirePerm(user, 'customers.edit');
  const f = customerFields(input);
  return runTx(['customers', 'auditLog'], 'readwrite', async (t) => {
    const c = await getOr(t, 'customers', id, 'Customer');
    await assertUniquePhone(t, f.phone, id);
    const before = { ...c };
    Object.assign(c, f, { updatedAt: nowIso() });
    await t.put('customers', c);
    await audit(t, user, 'customer.update', 'customer', id, 'Edited customer ' + c.name, { before, after: c });
    return c;
  });
}

function supplierFields(input) {
  const pan = text(input.pan, 'PAN / VAT number', { max: 20 }).replace(/\s/g, '');
  if (pan && !/^\d{9}$/.test(pan)) fail('PAN / VAT number in Nepal is 9 digits.');
  return {
    name: text(input.name, 'Supplier name', { required: true, max: 120 }),
    contactPerson: text(input.contactPerson, 'Contact person', { max: 100 }),
    phone: phone(input.phone),
    address: text(input.address, 'Address', { max: 200 }),
    pan,
    vatRegistered: !!input.vatRegistered,
    notes: text(input.notes, 'Notes', { max: 500 })
  };
}

async function assertUniqueSupplier(t, f, exceptId) {
  const all = (await t.getAll('suppliers')).filter((s) => s.id !== exceptId);
  const dupName = all.find((s) => norm(s.name) === norm(f.name));
  if (dupName) fail('A supplier named “' + dupName.name + '” already exists.');
  if (f.pan) {
    const dupPan = all.find((s) => s.pan === f.pan);
    if (dupPan) fail('PAN ' + f.pan + ' already belongs to supplier “' + dupPan.name + '”.');
  }
}

export function createSupplier(user, input) {
  requirePerm(user, 'suppliers.edit');
  const f = supplierFields(input);
  return runTx(['suppliers', 'auditLog', 'submissions'], 'readwrite', async (t) => {
    await claimSubmission(t, input.submitId);
    await assertUniqueSupplier(t, f);
    const s = { id: uid(), ...f, archived: false, createdAt: nowIso(), updatedAt: nowIso(), createdBy: user.id };
    await t.put('suppliers', s);
    await audit(t, user, 'supplier.create', 'supplier', s.id, 'Added supplier ' + s.name);
    return s;
  });
}

export function updateSupplier(user, id, input) {
  requirePerm(user, 'suppliers.edit');
  const f = supplierFields(input);
  return runTx(['suppliers', 'auditLog'], 'readwrite', async (t) => {
    const s = await getOr(t, 'suppliers', id, 'Supplier');
    await assertUniqueSupplier(t, f, id);
    const before = { ...s };
    Object.assign(s, f, { updatedAt: nowIso() });
    await t.put('suppliers', s);
    await audit(t, user, 'supplier.update', 'supplier', id, 'Edited supplier ' + s.name, { before, after: s });
    return s;
  });
}

export function setPartyArchived(user, store, id, archived) {
  requirePerm(user, store === 'customers' ? 'customers.edit' : 'suppliers.edit');
  return runTx([store, 'auditLog'], 'readwrite', async (t) => {
    const x = await getOr(t, store, id, store === 'customers' ? 'Customer' : 'Supplier');
    x.archived = !!archived;
    x.updatedAt = nowIso();
    await t.put(store, x);
    await audit(t, user, (store === 'customers' ? 'customer.' : 'supplier.') + (archived ? 'archive' : 'restore'), store.slice(0, -1), id, (archived ? 'Archived ' : 'Restored ') + x.name);
    return x;
  });
}

/* ======================= SALES ======================= */

/* Resolves the buyer: an existing customer id, a new customer (matched by phone), or walk-in. */
async function resolveCustomer(t, user, c) {
  if (!c) return null;
  if (c.id) {
    const x = await getOr(t, 'customers', c.id, 'Customer');
    return x;
  }
  const name = clean(c.name);
  if (!name) return null;
  const f = customerFields(c);
  if (f.phone) {
    const hit = (await t.byIndex('customers', 'phone', f.phone))[0];
    if (hit) return hit;
  } else {
    // No phone: reuse an existing phone-less customer with exactly the same name instead of creating duplicates.
    const hit = (await t.getAll('customers')).find((x) => !x.phone && norm(x.name) === norm(f.name));
    if (hit) return hit;
  }
  requirePerm(user, 'customers.edit');
  return insertCustomer(t, user, f);
}

function saleLines(items) {
  if (!Array.isArray(items) || !items.length) fail('Add at least one product to the bill.');
  if (items.length > 200) fail('Too many lines on one bill.');
  return items.map((it, i) => ({
    productId: it.productId || fail('Line ' + (i + 1) + ': choose a product from stock.'),
    qty: intQty(it.qty, 'Line ' + (i + 1) + ' quantity'),
    unitPrice: amount(it.unitPrice, 'Line ' + (i + 1) + ' price')
  }));
}

function discountInput(type, value, subtotal) {
  const dt = type === 'amt' ? 'amt' : 'pct';
  const dv = value === '' || value == null ? 0 : amount(value, 'Discount');
  if (dt === 'pct' && dv > 100) fail('Discount cannot be more than 100%.');
  if (dt === 'amt' && dv > subtotal) fail('Discount cannot be more than the subtotal.');
  return { discountType: dt, discountValue: dv };
}

export function createSale(user, input) {
  requirePerm(user, 'sales.create');
  const lines = saleLines(input.items);
  const date = when(input.date, 'Sale date');
  const notes = text(input.notes, 'Notes', { max: 500 });
  return runTx(['sales', 'products', 'stockMovements', 'customers', 'payments', 'meta', 'auditLog', 'submissions'], 'readwrite', async (t) => {
    await claimSubmission(t, input.submitId);

    // Load products once and check total quantity per product against stock.
    const prods = new Map();
    const need = new Map();
    for (const l of lines) {
      if (!prods.has(l.productId)) {
        const p = await getOr(t, 'products', l.productId, 'Product');
        if (p.archived) fail(productLabel(p) + ' is archived and cannot be sold.');
        prods.set(p.id, p);
      }
      need.set(l.productId, (need.get(l.productId) || 0) + l.qty);
    }
    for (const [pid, q] of need) {
      const p = prods.get(pid);
      if (q > p.qty) fail('Not enough stock for ' + productLabel(p) + ': ' + p.qty + ' available, ' + q + ' on this bill.');
    }

    const items = lines.map((l) => {
      const p = prods.get(l.productId);
      return { productId: p.id, sku: p.sku, name: productLabel(p), qty: l.qty, unitPrice: l.unitPrice, unitCost: p.costPrice || 0 };
    });
    const { subtotal } = billTotals(items);
    const disc = discountInput(input.discountType, input.discountValue, subtotal);
    const { discount, total } = billTotals(items, disc.discountType, disc.discountValue);
    const pays = normalisePayments(input.payments, total);
    const credit = round2(total - pays.paid);

    const customer = await resolveCustomer(t, user, input.customer);
    if (credit > 0) {
      if (!customer) fail('Rs. ' + credit + ' is left unpaid (credit). Enter the customer’s name and phone number for credit sales.');
      if (!customer.phone) fail('Credit sale: add a phone number for ' + customer.name + ' so the due can be followed up.');
    }

    const n = await nextSeq(t, 'invoice');
    const sale = {
      id: uid(), invoiceNo: seqNo('KI', n), date, createdAt: nowIso(), createdBy: user.id, createdByName: user.name,
      customerId: customer?.id || null, customerName: customer?.name || 'Walk-in Customer', customerPhone: customer?.phone || '',
      items, subtotal, ...disc, discount, total, notes, status: 'active', revisions: []
    };
    await t.put('sales', sale);

    for (const it of items) await moveStock(t, user, prods.get(it.productId), -it.qty, 'sale', { type: 'sale', id: sale.id, no: sale.invoiceNo }, 'Sold on ' + sale.invoiceNo, date);

    const groupId = pays.list.length > 1 ? uid() : null;
    const receiptNo = pays.list.length ? seqNo('PMT', await nextSeq(t, 'payment'), 5) : null;
    for (const p of pays.list) {
      await checkDuplicatePayment(t, { ...p, direction: 'in' }, true);
      await writePayment(t, user, {
        ...p, receiptNo, groupId, direction: 'in', refType: 'sale', refId: sale.id, refNo: sale.invoiceNo,
        partyType: 'customer', partyId: sale.customerId, partyName: sale.customerName, at: date, note: 'Paid at sale'
      });
    }
    await audit(t, user, 'sale.create', 'sale', sale.id, 'Invoice ' + sale.invoiceNo + ' for ' + sale.customerName + ' — ' + money(total) +
      ' (paid ' + money(pays.paid) + (credit > 0 ? ', credit ' + money(credit) : '') + ')');
    return sale;
  });
}

export function editSale(user, id, input) {
  requirePerm(user, 'sales.edit');
  const lines = saleLines(input.items);
  const reason = text(input.reason, 'Reason for the edit', { required: true, max: 300 });
  const notes = text(input.notes, 'Notes', { max: 500 });
  return runTx(['sales', 'products', 'stockMovements', 'customers', 'payments', 'returns', 'auditLog'], 'readwrite', async (t) => {
    const sale = await getOr(t, 'sales', id, 'Invoice');
    if (sale.status === 'cancelled') fail('A cancelled invoice cannot be edited.');
    const state = await docState(t, 'sale', sale);
    if (state.returns.length) fail('This invoice has returns recorded. Edit is disabled to keep the return history correct — cancel and re-issue instead.');

    const oldQty = new Map();
    for (const it of sale.items) if (it.productId) oldQty.set(it.productId, (oldQty.get(it.productId) || 0) + it.qty);
    const newQty = new Map();
    for (const l of lines) newQty.set(l.productId, (newQty.get(l.productId) || 0) + l.qty);

    const prods = new Map();
    for (const pid of new Set([...oldQty.keys(), ...newQty.keys()])) prods.set(pid, await getOr(t, 'products', pid, 'Product'));
    for (const pid of newQty.keys()) if (prods.get(pid).archived && !oldQty.has(pid)) fail(productLabel(prods.get(pid)) + ' is archived.');

    const oldCost = new Map(sale.items.filter((i) => i.productId).map((i) => [i.productId, i.unitCost]));
    const items = lines.map((l) => {
      const p = prods.get(l.productId);
      return { productId: p.id, sku: p.sku, name: productLabel(p), qty: l.qty, unitPrice: l.unitPrice, unitCost: oldCost.has(p.id) ? oldCost.get(p.id) : p.costPrice || 0 };
    });
    const { subtotal } = billTotals(items);
    const disc = discountInput(input.discountType, input.discountValue, subtotal);
    const { discount, total } = billTotals(items, disc.discountType, disc.discountValue);

    let customer = null;
    if (input.customer) customer = await resolveCustomer(t, user, input.customer);
    else if (sale.customerId) customer = await t.get('customers', sale.customerId);
    const credit = round2(total - state.paid);
    if (credit > 0 && !customer) fail('This bill would have ' + money(credit) + ' unpaid. Choose a customer (with phone) for credit.');

    const ref = { type: 'sale', id: sale.id, no: sale.invoiceNo };
    for (const [pid, p] of prods) {
      const delta = (newQty.get(pid) || 0) - (oldQty.get(pid) || 0);
      if (delta) await moveStock(t, user, p, -delta, 'sale_edit', ref, 'Invoice ' + sale.invoiceNo + ' edited');
    }

    const before = { items: sale.items, subtotal: sale.subtotal, discountType: sale.discountType, discountValue: sale.discountValue, discount: sale.discount, total: sale.total, customerId: sale.customerId, customerName: sale.customerName, notes: sale.notes };
    sale.revisions = [...(sale.revisions || []), { at: nowIso(), userId: user.id, userName: user.name, reason, before }];
    Object.assign(sale, { items, subtotal, ...disc, discount, total, notes, updatedAt: nowIso() });
    if (customer) Object.assign(sale, { customerId: customer.id, customerName: customer.name, customerPhone: customer.phone || '' });
    await t.put('sales', sale);
    await audit(t, user, 'sale.edit', 'sale', sale.id, 'Edited ' + sale.invoiceNo + ': ' + money(before.total) + ' → ' + money(total) + ' — ' + reason, { before });
    return sale;
  });
}

export function cancelSale(user, id, reasonIn) {
  requirePerm(user, 'sales.cancel');
  const reason = text(reasonIn, 'Reason for cancelling', { required: true, max: 300 });
  return runTx(['sales', 'products', 'stockMovements', 'payments', 'returns', 'auditLog'], 'readwrite', async (t) => {
    const sale = await getOr(t, 'sales', id, 'Invoice');
    if (sale.status === 'cancelled') fail('This invoice is already cancelled.');
    const state = await docState(t, 'sale', sale);
    const ref = { type: 'sale', id: sale.id, no: sale.invoiceNo };
    for (const [line, it] of sale.items.entries()) {
      if (!it.productId) continue; // legacy free-text lines never reduced stock
      const back = it.qty - (state.returnedQty[line] || 0);
      if (back > 0) await moveStock(t, user, await getOr(t, 'products', it.productId, 'Product'), back, 'sale_cancel', ref, 'Invoice ' + sale.invoiceNo + ' cancelled');
    }
    sale.status = 'cancelled';
    sale.cancelledAt = nowIso();
    sale.cancelledBy = user.id;
    sale.cancelReason = reason;
    await t.put('sales', sale);
    await audit(t, user, 'sale.cancel', 'sale', sale.id, 'Cancelled ' + sale.invoiceNo + ' (' + money(sale.total) + ') — ' + reason +
      (state.paid > 0 ? '. ' + money(state.paid) + ' was paid: refund due.' : ''));
    return sale;
  });
}

export function createSaleReturn(user, input) {
  requirePerm(user, 'sales.return');
  const reason = text(input.reason, 'Reason for return', { required: true, max: 300 });
  const date = when(input.date, 'Return date');
  return runTx(['sales', 'returns', 'products', 'stockMovements', 'payments', 'meta', 'auditLog', 'submissions'], 'readwrite', async (t) => {
    await claimSubmission(t, input.submitId);
    const sale = await getOr(t, 'sales', input.saleId, 'Invoice');
    if (sale.status === 'cancelled') fail('This invoice is cancelled; nothing can be returned.');
    const state = await docState(t, 'sale', sale);

    const items = [];
    for (const r of input.lines || []) {
      const q = Number(r.qty) || 0;
      if (!q) continue;
      const line = sale.items[r.line];
      if (!line) fail('Invalid invoice line.');
      const left = line.qty - (state.returnedQty[r.line] || 0);
      const qty = intQty(q, 'Return quantity for ' + line.name);
      if (qty > left) fail('Only ' + left + ' of ' + line.name + ' can still be returned.');
      items.push({ line: r.line, productId: line.productId || null, name: line.name, qty, unitPrice: round2(effectiveUnitPrice(sale, line)) });
    }
    if (!items.length) fail('Enter the quantity being returned.');

    // Amount = net price actually charged. When the whole invoice ends up returned, use the exact remainder (no rounding drift).
    let amt = round2(items.reduce((a, i) => a + i.qty * effectiveUnitPrice(sale, sale.items[i.line]), 0));
    const allBack = sale.items.every((l, idx) => l.qty === (state.returnedQty[idx] || 0) + items.filter((i) => i.line === idx).reduce((a, i) => a + i.qty, 0));
    if (allBack) amt = round2(sale.total - state.returned);
    amt = Math.min(amt, round2(sale.total - state.returned));

    const n = await nextSeq(t, 'saleReturn');
    const ret = {
      id: uid(), returnNo: seqNo('SR', n), kind: 'sale', refId: sale.id, refNo: sale.invoiceNo, partyId: sale.customerId, partyName: sale.customerName,
      date, items, amount: amt, restock: input.restock !== false, reason, createdAt: nowIso(), createdBy: user.id, createdByName: user.name
    };
    await t.put('returns', ret);
    if (ret.restock) {
      for (const it of items) {
        if (it.productId) await moveStock(t, user, await getOr(t, 'products', it.productId, 'Product'), it.qty, 'sale_return', { type: 'return', id: ret.id, no: ret.returnNo }, 'Returned on ' + sale.invoiceNo + ' — ' + reason, date);
      }
    }

    // Optional refund, limited to what the customer has overpaid after this return.
    const refundAmt = Number(input.refund?.amount) || 0;
    const overpaid = round2(state.paid - (state.net - amt));
    if (refundAmt > 0) {
      const m = method(input.refund.method);
      const a = amount(refundAmt, 'Refund amount', { allowZero: false });
      if (a > overpaid) fail('Refund can be at most ' + money(Math.max(0, overpaid)) + ' (what the customer paid beyond the new bill total).');
      const receiptNo = seqNo('PMT', await nextSeq(t, 'payment'), 5);
      await writePayment(t, user, {
        direction: 'out', refType: 'sale', refId: sale.id, refNo: sale.invoiceNo, partyType: 'customer', partyId: sale.customerId, partyName: sale.customerName,
        method: m, amount: a, reference: text(input.refund.reference, 'Refund reference', { max: 80 }), note: 'Refund for ' + ret.returnNo, at: date, receiptNo
      });
    }
    await audit(t, user, 'sale.return', 'sale', sale.id, 'Return ' + ret.returnNo + ' on ' + sale.invoiceNo + ': ' + items.map((i) => i.name + ' × ' + i.qty).join(', ') +
      ' — ' + money(amt) + (ret.restock ? ' (restocked)' : ' (not restocked)') + (refundAmt ? ', refunded ' + money(refundAmt) : ''));
    return ret;
  });
}

/* ======================= PAYMENTS ======================= */

/* Payment (or refund) against one invoice / purchase. */
export function addDocPayment(user, input) {
  const kind = input.refType;
  if (kind !== 'sale' && kind !== 'purchase') fail('Unknown document type.');
  const isRefund = !!input.refund;
  requirePerm(user, kind === 'sale' ? (isRefund ? 'payments.refund' : 'payments.receive') : (isRefund ? 'purchases.pay' : 'purchases.pay'));
  const m = method(input.method);
  const a = amount(input.amount, 'Amount', { allowZero: false });
  const reference = text(input.reference, 'Reference', { max: 80 });
  const note = text(input.note, 'Note', { max: 300 });
  const at = when(input.at, 'Payment date');
  return runTx(['sales', 'purchases', 'payments', 'returns', 'meta', 'auditLog', 'submissions'], 'readwrite', async (t) => {
    await claimSubmission(t, input.submitId);
    const doc = await getOr(t, kind === 'sale' ? 'sales' : 'purchases', input.refId, kind === 'sale' ? 'Invoice' : 'Purchase');
    const state = await docState(t, kind, doc);
    const no = kind === 'sale' ? doc.invoiceNo : doc.purchaseNo;
    if (isRefund) {
      if (a > state.refundDue) fail('Refund can be at most ' + money(state.refundDue) + '.');
    } else {
      if (doc.status === 'cancelled') fail('This document is cancelled.');
      if (state.balance <= 0) fail(no + ' is already fully paid.');
      if (a > state.balance) fail('Amount is more than the remaining balance of ' + money(state.balance) + '.');
    }
    // sale: in = payment, out = refund.  purchase: out = payment, in = refund from supplier.
    const direction = kind === 'sale' ? (isRefund ? 'out' : 'in') : (isRefund ? 'in' : 'out');
    const p = { method: m, amount: a, reference, direction, refId: doc.id };
    await checkDuplicatePayment(t, p, input.confirmDuplicate);
    const receiptNo = seqNo('PMT', await nextSeq(t, 'payment'), 5);
    const rec = await writePayment(t, user, {
      ...p, receiptNo, refType: kind, refNo: no,
      partyType: kind === 'sale' ? 'customer' : 'supplier', partyId: kind === 'sale' ? doc.customerId : doc.supplierId,
      partyName: kind === 'sale' ? doc.customerName : doc.supplierName, note, at
    });
    await audit(t, user, isRefund ? 'payment.refund' : 'payment.create', 'payment', rec.id,
      (isRefund ? 'Refund ' : 'Payment ') + receiptNo + ' ' + money(a) + ' ' + m + ' on ' + no + (reference ? ' (ref ' + reference + ')' : ''));
    return rec;
  });
}

/* Lump-sum payment from a customer / to a supplier, applied to the oldest open bills first. */
export function addPartyPayment(user, input) {
  const isCustomer = input.partyType === 'customer';
  requirePerm(user, isCustomer ? 'payments.receive' : 'purchases.pay');
  const m = method(input.method);
  const a = amount(input.amount, 'Amount', { allowZero: false });
  const reference = text(input.reference, 'Reference', { max: 80 });
  const note = text(input.note, 'Note', { max: 300 });
  const at = when(input.at, 'Payment date');
  const kind = isCustomer ? 'sale' : 'purchase';
  return runTx(['sales', 'purchases', 'payments', 'returns', 'customers', 'suppliers', 'meta', 'auditLog', 'submissions'], 'readwrite', async (t) => {
    await claimSubmission(t, input.submitId);
    const party = await getOr(t, isCustomer ? 'customers' : 'suppliers', input.partyId, isCustomer ? 'Customer' : 'Supplier');
    const docs = await t.byIndex(isCustomer ? 'sales' : 'purchases', isCustomer ? 'customerId' : 'supplierId', party.id);
    const views = new Map();
    for (const d of docs) views.set(d.id, await docState(t, kind, d));
    const open = openDocsOf(views, isCustomer ? 'customerId' : 'supplierId', party.id);
    const totalDue = round2(open.reduce((x, v) => x + v.balance, 0));
    if (totalDue <= 0) fail(party.name + ' has no outstanding balance.');
    if (a > totalDue) fail('Amount is more than the total outstanding of ' + money(totalDue) + '.');
    await checkDuplicatePayment(t, { method: m, amount: a, reference, direction: isCustomer ? 'in' : 'out' }, true);
    const { allocations } = allocate(open, a);
    const receiptNo = seqNo('PMT', await nextSeq(t, 'payment'), 5);
    const groupId = uid();
    for (const al of allocations) {
      const d = views.get(al.id).doc;
      await writePayment(t, user, {
        method: m, amount: al.amount, reference, note, at, receiptNo, groupId,
        direction: isCustomer ? 'in' : 'out', refType: kind, refId: d.id, refNo: isCustomer ? d.invoiceNo : d.purchaseNo,
        partyType: input.partyType, partyId: party.id, partyName: party.name
      });
    }
    await audit(t, user, 'payment.create', isCustomer ? 'customer' : 'supplier', party.id,
      (isCustomer ? 'Received ' : 'Paid ') + money(a) + ' ' + m + (isCustomer ? ' from ' : ' to ') + party.name + ' (' + receiptNo + ') across ' +
      allocations.length + ' bill(s)' + (reference ? ', ref ' + reference : ''));
    return { receiptNo, allocations };
  });
}

export function voidPayment(user, id, reasonIn) {
  requirePerm(user, 'payments.void');
  const reason = text(reasonIn, 'Reason', { required: true, max: 300 });
  return runTx(['payments', 'auditLog'], 'readwrite', async (t) => {
    const p = await getOr(t, 'payments', id, 'Payment');
    if (p.voided) fail('This payment is already voided.');
    Object.assign(p, { voided: true, voidedAt: nowIso(), voidedBy: user.id, voidedByName: user.name, voidReason: reason });
    await t.put('payments', p);
    await audit(t, user, 'payment.void', 'payment', p.id, 'Voided ' + p.receiptNo + ' ' + money(p.amount) + ' ' + p.method + ' on ' + (p.refNo || '') + ' — ' + reason);
    return p;
  });
}

/* ======================= PURCHASES ======================= */

export function createPurchase(user, input) {
  requirePerm(user, 'purchases.create');
  if (!Array.isArray(input.items) || !input.items.length) fail('Add at least one product to the purchase.');
  const lines = input.items.map((it, i) => ({
    productId: it.productId || fail('Line ' + (i + 1) + ': choose a product.'),
    qty: intQty(it.qty, 'Line ' + (i + 1) + ' quantity'),
    unitCost: amount(it.unitCost, 'Line ' + (i + 1) + ' purchase price', { allowZero: false })
  }));
  const date = when(input.date, 'Purchase date');
  const supplierInvoiceNo = text(input.supplierInvoiceNo, 'Supplier bill number', { max: 60 });
  const notes = text(input.notes, 'Notes', { max: 500 });
  return runTx(['purchases', 'products', 'stockMovements', 'suppliers', 'payments', 'meta', 'auditLog', 'submissions'], 'readwrite', async (t) => {
    await claimSubmission(t, input.submitId);
    const sup = await getOr(t, 'suppliers', input.supplierId, 'Supplier');
    if (supplierInvoiceNo) {
      const existing = (await t.byIndex('purchases', 'supplierId', sup.id)).find((p) => p.status !== 'cancelled' && norm(p.supplierInvoiceNo) === norm(supplierInvoiceNo));
      if (existing) fail('Supplier bill ' + supplierInvoiceNo + ' from ' + sup.name + ' is already entered as ' + existing.purchaseNo + '.');
    }
    const prods = new Map();
    for (const l of lines) if (!prods.has(l.productId)) prods.set(l.productId, await getOr(t, 'products', l.productId, 'Product'));
    const items = lines.map((l) => ({ productId: l.productId, sku: prods.get(l.productId).sku, name: productLabel(prods.get(l.productId)), qty: l.qty, unitCost: l.unitCost, unitPrice: l.unitCost }));
    const { subtotal } = billTotals(items);
    const disc = discountInput(input.discountType, input.discountValue, subtotal);
    const { discount, total } = billTotals(items, disc.discountType, disc.discountValue);
    const pays = normalisePayments(input.payments, total);
    if (pays.list.length) requirePerm(user, 'purchases.pay');

    const n = await nextSeq(t, 'purchase');
    const pur = {
      id: uid(), purchaseNo: seqNo('PO', n), supplierInvoiceNo, supplierId: sup.id, supplierName: sup.name, date,
      // unitPrice mirrors unitCost so the shared return/ledger maths works for purchases too.
      items, subtotal, ...disc, discount, total, notes, status: 'active',
      createdAt: nowIso(), createdBy: user.id, createdByName: user.name
    };
    await t.put('purchases', pur);

    const factor = subtotal > 0 ? total / subtotal : 1;
    for (const it of items) {
      const p = prods.get(it.productId);
      const netCost = round2(it.unitCost * factor);
      const oldQty = Math.max(0, p.qty);
      p.costPrice = p.costPrice > 0 && oldQty > 0 ? round2((oldQty * p.costPrice + it.qty * netCost) / (oldQty + it.qty)) : netCost;
      p.lastPurchasePrice = it.unitCost;
      if (!p.supplierId) p.supplierId = sup.id;
      await moveStock(t, user, p, it.qty, 'purchase', { type: 'purchase', id: pur.id, no: pur.purchaseNo }, 'Purchased from ' + sup.name, date);
    }
    const receiptNo = pays.list.length ? seqNo('PMT', await nextSeq(t, 'payment'), 5) : null;
    for (const p of pays.list) {
      await checkDuplicatePayment(t, { ...p, direction: 'out' }, true);
      await writePayment(t, user, { ...p, receiptNo, direction: 'out', refType: 'purchase', refId: pur.id, refNo: pur.purchaseNo, partyType: 'supplier', partyId: sup.id, partyName: sup.name, at: date, note: 'Paid at purchase' });
    }
    await audit(t, user, 'purchase.create', 'purchase', pur.id, 'Purchase ' + pur.purchaseNo + ' from ' + sup.name + ' — ' + money(total) + ' (paid ' + money(pays.paid) + ')');
    return pur;
  });
}

export function cancelPurchase(user, id, reasonIn) {
  requirePerm(user, 'purchases.cancel');
  const reason = text(reasonIn, 'Reason for cancelling', { required: true, max: 300 });
  return runTx(['purchases', 'products', 'stockMovements', 'payments', 'returns', 'auditLog'], 'readwrite', async (t) => {
    const pur = await getOr(t, 'purchases', id, 'Purchase');
    if (pur.status === 'cancelled') fail('This purchase is already cancelled.');
    const state = await docState(t, 'purchase', pur);
    const ref = { type: 'purchase', id: pur.id, no: pur.purchaseNo };
    for (const [line, it] of pur.items.entries()) {
      const back = it.qty - (state.returnedQty[line] || 0);
      if (back > 0) await moveStock(t, user, await getOr(t, 'products', it.productId, 'Product'), -back, 'purchase_cancel', ref, 'Purchase ' + pur.purchaseNo + ' cancelled');
    }
    Object.assign(pur, { status: 'cancelled', cancelledAt: nowIso(), cancelledBy: user.id, cancelReason: reason });
    await t.put('purchases', pur);
    await audit(t, user, 'purchase.cancel', 'purchase', pur.id, 'Cancelled ' + pur.purchaseNo + ' — ' + reason + (state.paid > 0 ? '. ' + money(state.paid) + ' was paid: refund due from supplier.' : ''));
    return pur;
  });
}

export function createPurchaseReturn(user, input) {
  requirePerm(user, 'purchases.return');
  const reason = text(input.reason, 'Reason for return', { required: true, max: 300 });
  const date = when(input.date, 'Return date');
  return runTx(['purchases', 'returns', 'products', 'stockMovements', 'payments', 'meta', 'auditLog', 'submissions'], 'readwrite', async (t) => {
    await claimSubmission(t, input.submitId);
    const pur = await getOr(t, 'purchases', input.purchaseId, 'Purchase');
    if (pur.status === 'cancelled') fail('This purchase is cancelled.');
    const state = await docState(t, 'purchase', pur);
    const items = [];
    for (const r of input.lines || []) {
      const q = Number(r.qty) || 0;
      if (!q) continue;
      const line = pur.items[r.line];
      if (!line) fail('Invalid purchase line.');
      const left = line.qty - (state.returnedQty[r.line] || 0);
      const qty = intQty(q, 'Return quantity for ' + line.name);
      if (qty > left) fail('Only ' + left + ' of ' + line.name + ' can still be returned.');
      items.push({ line: r.line, productId: line.productId, name: line.name, qty, unitPrice: round2(effectiveUnitPrice(pur, line)) });
    }
    if (!items.length) fail('Enter the quantity being returned.');
    let amt = round2(items.reduce((a, i) => a + i.qty * effectiveUnitPrice(pur, pur.items[i.line]), 0));
    amt = Math.min(amt, round2(pur.total - state.returned));
    const n = await nextSeq(t, 'purchaseReturn');
    const ret = {
      id: uid(), returnNo: seqNo('PR', n), kind: 'purchase', refId: pur.id, refNo: pur.purchaseNo, partyId: pur.supplierId, partyName: pur.supplierName,
      date, items, amount: amt, restock: false, reason, createdAt: nowIso(), createdBy: user.id, createdByName: user.name
    };
    await t.put('returns', ret);
    for (const it of items) await moveStock(t, user, await getOr(t, 'products', it.productId, 'Product'), -it.qty, 'purchase_return', { type: 'return', id: ret.id, no: ret.returnNo }, 'Returned to ' + pur.supplierName + ' — ' + reason, date);

    const refundAmt = Number(input.refund?.amount) || 0;
    if (refundAmt > 0) {
      requirePerm(user, 'purchases.pay');
      const overpaid = round2(state.paid - (state.net - amt));
      const a = amount(refundAmt, 'Refund amount', { allowZero: false });
      if (a > overpaid) fail('Supplier refund can be at most ' + money(Math.max(0, overpaid)) + '.');
      const receiptNo = seqNo('PMT', await nextSeq(t, 'payment'), 5);
      await writePayment(t, user, {
        direction: 'in', refType: 'purchase', refId: pur.id, refNo: pur.purchaseNo, partyType: 'supplier', partyId: pur.supplierId, partyName: pur.supplierName,
        method: method(input.refund.method), amount: a, reference: text(input.refund.reference, 'Reference', { max: 80 }), note: 'Supplier refund for ' + ret.returnNo, at: date, receiptNo
      });
    }
    await audit(t, user, 'purchase.return', 'purchase', pur.id, 'Return ' + ret.returnNo + ' to ' + pur.supplierName + ': ' + items.map((i) => i.name + ' × ' + i.qty).join(', ') + ' — ' + money(amt));
    return ret;
  });
}

/* ======================= EXPENSES ======================= */

export const EXPENSE_CATEGORIES = ['Rent', 'Staff salary', 'Electricity', 'Transportation', 'Maintenance', 'Internet / phone', 'Tea / snacks', 'Other'];

export function createExpense(user, input) {
  requirePerm(user, 'expenses.create');
  const category = EXPENSE_CATEGORIES.includes(input.category) ? input.category : fail('Choose an expense category.');
  const a = amount(input.amount, 'Amount', { allowZero: false });
  const m = method(input.method);
  const date = when(input.date, 'Expense date');
  const paidTo = text(input.paidTo, 'Paid to', { max: 100 });
  const note = text(input.note, 'Note', { max: 300 });
  if (category === 'Other' && !note) fail('Add a note describing this expense.');
  return runTx(['expenses', 'meta', 'auditLog', 'submissions'], 'readwrite', async (t) => {
    await claimSubmission(t, input.submitId);
    const n = await nextSeq(t, 'expense');
    const e = { id: uid(), expenseNo: seqNo('EX', n), date, category, amount: a, method: m, paidTo, note, voided: false, createdAt: nowIso(), createdBy: user.id, createdByName: user.name };
    await t.put('expenses', e);
    await audit(t, user, 'expense.create', 'expense', e.id, 'Expense ' + e.expenseNo + ' ' + category + ' ' + money(a) + ' (' + m + ')');
    return e;
  });
}

export function voidExpense(user, id, reasonIn) {
  requirePerm(user, 'expenses.void');
  const reason = text(reasonIn, 'Reason', { required: true, max: 300 });
  return runTx(['expenses', 'auditLog'], 'readwrite', async (t) => {
    const e = await getOr(t, 'expenses', id, 'Expense');
    if (e.voided) fail('Already voided.');
    Object.assign(e, { voided: true, voidedAt: nowIso(), voidedBy: user.id, voidReason: reason });
    await t.put('expenses', e);
    await audit(t, user, 'expense.void', 'expense', e.id, 'Voided expense ' + e.expenseNo + ' ' + money(e.amount) + ' — ' + reason);
    return e;
  });
}

/* ======================= USERS & SETTINGS ======================= */

function validPassword(pw, username) {
  const problem = passwordProblem(pw, username);
  if (problem) fail(problem);
  if (isDefaultCredential(username, pw)) fail('You cannot use the original shared password. Choose a new one.');
  return pw;
}
function validUsername(u) {
  const s = String(u || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(s)) fail('User ID must be 3–32 characters: letters, numbers, dot, dash or underscore.');
  return s;
}

export function createUser(user, input) {
  requirePerm(user, 'users.manage');
  const username = validUsername(input.username);
  const name = text(input.name, 'Full name', { required: true, max: 80 });
  if (!['owner', 'manager', 'sales', 'inventory'].includes(input.role)) fail('Choose a role.');
  const salt = randomSalt();
  const hash = hashPassword(salt, username, validPassword(input.password, username));
  return runTx(['users', 'auditLog'], 'readwrite', async (t) => {
    if ((await t.byIndex('users', 'username', username)).length) fail('User ID “' + username + '” is already taken.');
    const u = { id: uid(), username, name, role: input.role, salt, hash, active: true, createdAt: nowIso(), createdBy: user.id, mustChangePassword: true };
    await t.put('users', u);
    await audit(t, user, 'user.create', 'user', u.id, 'Created user ' + username + ' (' + input.role + ')');
    return { id: u.id };
  });
}

async function assertOwnerRemains(t, changedId, nextRole, nextActive) {
  const owners = (await t.getAll('users')).filter((u) => u.active && u.role === 'owner' && !(u.id === changedId && (nextRole !== 'owner' || !nextActive)));
  if (!owners.length) fail('At least one active Owner / Admin account must remain.');
}

export function updateUser(user, id, input) {
  requirePerm(user, 'users.manage');
  if (!['owner', 'manager', 'sales', 'inventory'].includes(input.role)) fail('Choose a role.');
  const name = text(input.name, 'Full name', { required: true, max: 80 });
  return runTx(['users', 'auditLog'], 'readwrite', async (t) => {
    const u = await getOr(t, 'users', id, 'User');
    await assertOwnerRemains(t, id, input.role, !!input.active);
    const before = { name: u.name, role: u.role, active: u.active };
    Object.assign(u, { name, role: input.role, active: !!input.active, updatedAt: nowIso() });
    if (!u.active) u.sessionVersion = (u.sessionVersion || 0) + 1;
    await t.put('users', u);
    await audit(t, user, 'user.update', 'user', id, 'Updated user ' + u.username + ': ' + JSON.stringify(before) + ' → ' + JSON.stringify({ name, role: u.role, active: u.active }));
    return { id };
  });
}

export function resetPassword(user, id, newPassword) {
  requirePerm(user, 'users.manage');
  return runTx(['users', 'auditLog'], 'readwrite', async (t) => {
    const u = await getOr(t, 'users', id, 'User');
    validPassword(newPassword, u.username);
    u.salt = randomSalt();
    u.hash = hashPassword(u.salt, u.username, newPassword);
    u.mustChangePassword = u.id !== user.id;
    u.defaultPassword = false; // verified above: the new password is not the shared one
    u.sessionVersion = (u.sessionVersion || 0) + 1;
    await t.put('users', u);
    await audit(t, user, 'user.password_reset', 'user', id, 'Password reset for ' + u.username);
    return { id };
  });
}

export function changeOwnPassword(user, current, next, confirm) {
  if (typeof confirm === 'string' && confirm !== next) fail('The new password and its confirmation do not match.');
  if (current === next) fail('The new password must be different from the current one.');
  return runTx(['users', 'auditLog'], 'readwrite', async (t) => {
    const u = await getOr(t, 'users', user.id, 'User');
    if (!safeEqual(hashPassword(u.salt, u.username, current), u.hash)) fail('Current password is incorrect.');
    validPassword(next, u.username);
    u.salt = randomSalt();
    u.hash = hashPassword(u.salt, u.username, next);
    u.mustChangePassword = false;
    u.defaultPassword = false; // verified: next is not the shared password
    u.passwordChangedAt = nowIso();
    await t.put('users', u);
    await audit(t, user, 'user.password_change', 'user', u.id, u.username + ' changed their password');
    return { id: u.id };
  });
}

export const DEFAULT_SETTINGS = {
  shopName: 'Kheral Impourium', tagline: 'Tyre Stock & Sales', address: '', phone: '', pan: '',
  invoiceFooter: 'Thank you for your business.', receiptWidth: '80', defaultMinStock: 2, storageWarnPct: 90
};

export function updateSettings(user, input) {
  requirePerm(user, 'settings.edit');
  const pan = text(input.pan, 'PAN / VAT number', { max: 20 }).replace(/\s/g, '');
  if (pan && !/^\d{9}$/.test(pan)) fail('PAN / VAT number in Nepal is 9 digits.');
  const s = {
    shopName: text(input.shopName, 'Shop name', { required: true, max: 80 }),
    tagline: text(input.tagline, 'Tagline', { max: 80 }),
    address: text(input.address, 'Address', { max: 200 }),
    phone: text(input.phone, 'Phone', { max: 60 }),
    pan,
    invoiceFooter: text(input.invoiceFooter, 'Invoice footer', { max: 200 }),
    receiptWidth: input.receiptWidth === '58' ? '58' : '80',
    defaultMinStock: intQty(input.defaultMinStock ?? 0, 'Default minimum stock', { min: 0 }),
    storageWarnPct: intQty(input.storageWarnPct ?? 90, 'Storage warning level', { min: 50 })
  };
  if (s.storageWarnPct > 99) fail('Storage warning level must be between 50 and 99%.');
  return runTx(['meta', 'auditLog'], 'readwrite', async (t) => {
    await t.put('meta', { id: 'settings', ...s });
    await audit(t, user, 'settings.update', 'settings', 'settings', 'Updated shop settings');
    return s;
  });
}
