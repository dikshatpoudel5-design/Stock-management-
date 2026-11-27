/* Unit tests for the pure calculation layer. Run: npm test (Node 20+, no dependencies). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allocate, billTotals, buildLedger, buildReport, discountAmount, effectiveUnitPrice, monthlySales, openDocsOf, paymentStatus, stockIntegrity } from '../src/lib/ledger.js';
import { dayKey, fromInputDate, fromInputDateTime, money, money2, round2, toInputDateTime } from '../src/lib/utils.js';
import { csvObjects, parseCSV, toCSV } from '../src/lib/csv.js';
import { convertLegacy } from '../src/db/init.js';
import { hashPassword } from '../src/lib/hash.js';

const sale = (o) => ({ id: o.id, invoiceNo: o.id, date: o.date || '2026-11-27T05:00:00.000Z', customerId: o.customerId || 'c1', status: o.status || 'active', items: o.items, subtotal: o.subtotal, discount: o.discount || 0, total: o.total });
const pay = (o) => ({ id: Math.random().toString(36), refType: 'sale', direction: 'in', method: 'cash', at: '2026-11-27T06:00:00.000Z', voided: false, ...o });

test('money is rounded and formatted the Nepali/Indian way', () => {
  assert.equal(money(120000), 'Rs. 1,20,000');
  assert.equal(money(1234.5), 'Rs. 1,234.5');
  assert.equal(money2(20000), 'Rs. 20,000.00');
  assert.equal(money(-50), '−Rs. 50');
  assert.equal(round2(0.1 + 0.2), 0.3);
  assert.equal(round2(1.005), 1.01);
});

test('Nepal time (UTC+05:45) day boundaries', () => {
  // 18:14 UTC on 26 Nov = 23:59 NPT on 26 Nov; 18:15 UTC = 00:00 NPT on 27 Nov
  assert.equal(dayKey('2026-11-26T18:14:00.000Z'), '2026-11-26');
  assert.equal(dayKey('2026-11-26T18:15:00.000Z'), '2026-11-27');
  assert.equal(fromInputDateTime('2026-11-27T10:00'), '2026-11-27T04:15:00.000Z');
  assert.equal(toInputDateTime('2026-11-27T04:15:00.000Z'), '2026-11-27T10:00');
  assert.equal(dayKey(fromInputDate('2026-01-01')), '2026-01-01');
  assert.equal(fromInputDateTime('nonsense'), '');
});

test('bill totals with percentage and amount discounts', () => {
  const items = [{ qty: 2, unitPrice: 1500 }, { qty: 1, unitPrice: 999.99 }];
  assert.deepEqual(billTotals(items, 'pct', 10), { subtotal: 3999.99, discount: 400, total: 3599.99 });
  assert.deepEqual(billTotals(items, 'amt', 500), { subtotal: 3999.99, discount: 500, total: 3499.99 });
  assert.equal(discountAmount(100, 'amt', 500), 100, 'discount is capped at subtotal');
  assert.equal(discountAmount(100, 'pct', 150), 100);
});

test('split payment: 20,000 = 10,000 cash + 5,000 QR + 5,000 credit', () => {
  const s = sale({ id: 'S1', items: [{ qty: 4, unitPrice: 5000, unitCost: 3500 }], subtotal: 20000, total: 20000 });
  const L = buildLedger({ sales: [s], payments: [pay({ refId: 'S1', amount: 10000 }), pay({ refId: 'S1', amount: 5000, method: 'qr' })] });
  const v = L.saleViews.get('S1');
  assert.equal(v.paid, 15000);
  assert.equal(v.balance, 5000);
  assert.equal(v.status, 'partial');
  assert.equal(L.customerTotals.get('c1').due, 5000);
});

test('payment status transitions and voided payments are ignored', () => {
  assert.equal(paymentStatus(100, 0), 'unpaid');
  assert.equal(paymentStatus(100, 40), 'partial');
  assert.equal(paymentStatus(100, 100), 'paid');
  assert.equal(paymentStatus(100, 120), 'refund_due');
  assert.equal(paymentStatus(0, 0, true), 'cancelled');
  const s = sale({ id: 'S2', items: [{ qty: 1, unitPrice: 100 }], subtotal: 100, total: 100 });
  const L = buildLedger({ sales: [s], payments: [pay({ refId: 'S2', amount: 100, voided: true })] });
  assert.equal(L.saleViews.get('S2').status, 'unpaid');
});

test('returns reduce the bill; overpayment becomes refund due; refunds settle it', () => {
  const s = sale({ id: 'S3', items: [{ qty: 2, unitPrice: 1000 }], subtotal: 2000, total: 2000 });
  const ret = { id: 'R1', kind: 'sale', refId: 'S3', amount: 1000, restock: true, items: [{ line: 0, qty: 1 }], date: '2026-11-27T07:00:00.000Z' };
  let L = buildLedger({ sales: [s], payments: [pay({ refId: 'S3', amount: 2000 })], returns: [ret] });
  let v = L.saleViews.get('S3');
  assert.equal(v.net, 1000);
  assert.equal(v.refundDue, 1000);
  assert.equal(v.status, 'refund_due');
  assert.equal(v.returnedQty[0], 1);
  L = buildLedger({ sales: [s], payments: [pay({ refId: 'S3', amount: 2000 }), pay({ refId: 'S3', amount: 1000, direction: 'out' })], returns: [ret] });
  v = L.saleViews.get('S3');
  assert.equal(v.status, 'paid');
  assert.equal(v.due, 0);
});

test('effective unit price spreads the invoice discount across lines', () => {
  const s = { subtotal: 2000, discount: 200, items: [{ unitPrice: 1500 }, { unitPrice: 500 }] };
  assert.equal(effectiveUnitPrice(s, s.items[0]), 1350);
  assert.equal(effectiveUnitPrice(s, s.items[1]), 450);
});

test('cancelled invoice owes nothing; money paid becomes refund due', () => {
  const s = sale({ id: 'S4', status: 'cancelled', items: [{ qty: 1, unitPrice: 500 }], subtotal: 500, total: 500 });
  const v = buildLedger({ sales: [s], payments: [pay({ refId: 'S4', amount: 200 })] }).saleViews.get('S4');
  assert.equal(v.net, 0);
  assert.equal(v.refundDue, 200);
  assert.equal(v.status, 'refund_due');
});

test('supplier side: purchase payments are direction out', () => {
  const p = { id: 'P1', supplierId: 'sup', date: '2026-11-20T05:00:00.000Z', status: 'active', items: [{ qty: 10, unitPrice: 300, unitCost: 300 }], subtotal: 3000, discount: 0, total: 3000 };
  const L = buildLedger({ purchases: [p], payments: [pay({ refType: 'purchase', refId: 'P1', direction: 'out', amount: 1000 })] });
  assert.equal(L.purchaseViews.get('P1').balance, 2000);
  assert.equal(L.supplierTotals.get('sup').due, 2000);
});

test('FIFO allocation applies money to oldest bills first', () => {
  const s1 = sale({ id: 'A', date: '2026-10-01T05:00:00.000Z', items: [{ qty: 1, unitPrice: 300 }], subtotal: 300, total: 300 });
  const s2 = sale({ id: 'B', date: '2026-11-01T05:00:00.000Z', items: [{ qty: 1, unitPrice: 500 }], subtotal: 500, total: 500 });
  const L = buildLedger({ sales: [s2, s1] });
  const open = openDocsOf(L.saleViews, 'customerId', 'c1');
  assert.deepEqual(open.map((v) => v.id), ['A', 'B']);
  assert.deepEqual(allocate(open, 450).allocations, [{ id: 'A', amount: 300 }, { id: 'B', amount: 150 }]);
  assert.equal(allocate(open, 900).unallocated, 100);
});

test('report separates revenue, money received, credit and profit', () => {
  const day = '2026-11-27T05:00:00.000Z';
  const s1 = sale({ id: 'X1', date: day, items: [{ qty: 4, unitPrice: 5000, unitCost: 3500 }], subtotal: 20000, total: 20000 });
  const s2 = sale({ id: 'X2', date: day, status: 'cancelled', items: [{ qty: 1, unitPrice: 9999, unitCost: 1 }], subtotal: 9999, total: 9999 });
  const payments = [pay({ refId: 'X1', amount: 10000, at: day }), pay({ refId: 'X1', amount: 5000, method: 'qr', at: day })];
  const expenses = [{ id: 'E1', date: day, category: 'Rent', amount: 2000, method: 'cash', voided: false }, { id: 'E2', date: day, category: 'Other', amount: 999, method: 'cash', voided: true }];
  const products = [{ id: 'p', qty: 6, costPrice: 3500, sellingPrice: 5000 }];
  const data = { sales: [s1, s2], payments, expenses, products, purchases: [], returns: [] };
  const r = buildReport(data, buildLedger(data), '2026-11-27', '2026-11-27');
  assert.equal(r.revenue, 20000, 'cancelled invoice excluded');
  assert.equal(r.collections.cash, 10000);
  assert.equal(r.collections.qr, 5000);
  assert.equal(r.collections.total, 15000);
  assert.equal(r.creditGiven, 5000);
  assert.equal(r.customerCredit, 5000);
  assert.equal(r.cogs, 14000);
  assert.equal(r.grossProfit, 6000);
  assert.equal(r.totalExpenses, 2000, 'voided expense excluded');
  assert.equal(r.netProfit, 4000);
  assert.equal(r.netFlow.cash, 8000);
  assert.equal(r.inventoryCost, 21000);
  assert.equal(r.daily[0].cash, 10000);
});

test('restocked returns reverse cost of goods; damaged returns do not', () => {
  const day = '2026-11-27T05:00:00.000Z';
  const s = sale({ id: 'Y', date: day, items: [{ qty: 2, unitPrice: 1000, unitCost: 600 }], subtotal: 2000, total: 2000 });
  const mk = (restock) => ({ sales: [s], payments: [], expenses: [], products: [], purchases: [], returns: [{ id: 'R', kind: 'sale', refId: 'Y', amount: 1000, restock, date: day, items: [{ line: 0, qty: 1 }] }] });
  const a = mk(true); const b = mk(false);
  assert.equal(buildReport(a, buildLedger(a), '2026-11-27', '2026-11-27').grossProfit, 400);
  assert.equal(buildReport(b, buildLedger(b), '2026-11-27', '2026-11-27').grossProfit, -200);
});

test('monthly sales series', () => {
  const s = [sale({ id: 'M', date: '2026-10-15T05:00:00.000Z', items: [], subtotal: 100, total: 100 })];
  const out = monthlySales(s, [], '2026-11', 3);
  assert.deepEqual(out.map((x) => x.key), ['2026-09', '2026-10', '2026-11']);
  assert.equal(out[1].value, 100);
});

test('stock integrity check finds mismatches', () => {
  const products = [{ id: 'a', sku: 'A', qty: 5 }, { id: 'b', sku: 'B', qty: 2 }];
  const moves = [{ productId: 'a', qtyChange: 7 }, { productId: 'a', qtyChange: -2 }, { productId: 'b', qtyChange: 3 }];
  assert.deepEqual(stockIntegrity(products, moves).map((p) => p.label), ['B']);
});

test('CSV round trip with commas, quotes, newlines and formula injection guard', () => {
  const csv = toCSV([{ a: 'x, "y"', b: 'line1\nline2', c: '=SUM(A1)', d: 5 }], [['A', (r) => r.a], ['B', (r) => r.b], ['C', (r) => r.c], ['D', (r) => r.d]]);
  const rows = parseCSV(csv);
  assert.deepEqual(rows[1], ['x, "y"', 'line1\nline2', "'=SUM(A1)", '5']);
  const objs = csvObjects('Selling Price,Size\r\n1200,100/80-17\r\n');
  assert.equal(objs[0].sellingprice, '1200');
  assert.equal(objs[0].size, '100/80-17');
});

test('legacy localStorage data converts without inventing stock changes', () => {
  const legacy = {
    stock: [{ id: 'o1', size: '100/80-12', brand: 'MRF', rack: '2 Back', qty: 3, addedAt: '2026-11-01T00:00:00.000Z' }],
    sales: [
      { id: 's', billNo: 'KI-0007', date: '2026-11-02T00:00:00.000Z', customer: 'Ram', type: 'single', items: [{ name: '100/80-12 MRF', qty: 1, unit: 1200 }], discountPct: 0, subtotal: 1200, discount: 0, total: 1200, status: 'paid', method: 'online', paidAt: '2026-11-02T01:00:00.000Z' },
      { id: 't', billNo: 'KI-0008', date: '2026-11-03T00:00:00.000Z', customer: 'ram ', type: 'single', items: [{ name: 'x', qty: 1, unit: 500 }], discountPct: 0, subtotal: 500, discount: 0, total: 500, status: 'due', method: null }
    ],
    billNo: 8
  };
  const c = convertLegacy(legacy, 2);
  assert.equal(c.products.length, 1);
  assert.equal(c.products[0].qty, 3);
  assert.equal(c.movements.length, 1, 'only the opening balance');
  assert.equal(c.customers.length, 1, 'same name merged');
  assert.equal(c.sales.length, 2);
  assert.equal(c.payments.length, 1);
  assert.equal(c.payments[0].method, 'bank');
  assert.equal(c.counters.invoice, 8);
  const L = buildLedger({ sales: c.sales, payments: c.payments });
  assert.equal(L.customerTotals.get(c.customers[0].id).due, 500);
});

test('original owner credentials still verify against the bootstrap hash', () => {
  assert.equal(hashPassword('kheral-impourium::auth::v1', 'prabhupada108', 'srillaprabhupada'), 'c9180b2b5ac7dd0158c4df551e7a9156fb75fb7fd0c72241e099b3e1844a96f7');
});
