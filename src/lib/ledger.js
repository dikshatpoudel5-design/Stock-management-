/* Pure, side-effect-free calculations over saved records.
 * Every balance, status and report number in the app comes from here, so
 * nothing on screen is a manually-typed total.
 *
 * Money conventions
 *  - payment.direction 'in'  = money received by the shop
 *  - payment.direction 'out' = money paid out by the shop
 *  - For a sale:     in = customer payment, out = refund to customer
 *  - For a purchase: out = payment to supplier, in = refund from supplier
 *  - "Credit" is never a payment method; it is whatever remains unpaid. */
import { dayKey, monthKey, round2, sumBy } from './utils.js';

export function discountAmount(subtotal, type, value) {
  const s = round2(subtotal);
  const v = Number(value) || 0;
  if (v <= 0 || s <= 0) return 0;
  if (type === 'pct') return round2(Math.min(s, (s * Math.min(100, v)) / 100));
  return round2(Math.min(s, v));
}

/* Totals for a list of {qty, unitPrice} lines plus an invoice-level discount. */
export function billTotals(items, discountType, discountValue) {
  const subtotal = sumBy(items, (i) => round2((Number(i.qty) || 0) * (Number(i.unitPrice) || 0)));
  const discount = discountAmount(subtotal, discountType, discountValue);
  return { subtotal, discount, total: round2(subtotal - discount) };
}

/* Net (after invoice discount) price per unit of a line — used for returns. */
export function effectiveUnitPrice(doc, line) {
  if (!doc.subtotal) return 0;
  const factor = (doc.subtotal - (doc.discount || 0)) / doc.subtotal;
  return (Number(line.unitPrice) || 0) * factor;
}

export function paymentStatus(net, paid, cancelled) {
  const due = round2(net - paid);
  if (cancelled) return due < 0 ? 'refund_due' : 'cancelled';
  if (due < 0) return 'refund_due';
  if (net <= 0) return 'paid';
  if (due === 0) return 'paid';
  if (paid > 0) return 'partial';
  return 'unpaid';
}

export const STATUS_LABEL = {
  paid: 'Paid', partial: 'Partially Paid', unpaid: 'Unpaid', cancelled: 'Cancelled', refund_due: 'Refund Due'
};
export const STATUS_BADGE = {
  paid: 'badge-ok', partial: 'badge-warn', unpaid: 'badge-due', cancelled: 'badge-muted', refund_due: 'badge-online'
};

function group(list, key) {
  const m = new Map();
  for (const x of list) {
    const k = key(x);
    if (k == null) continue;
    let a = m.get(k);
    if (!a) m.set(k, (a = []));
    a.push(x);
  }
  return m;
}

/* Signed amount a payment contributes to settling its document. */
function settles(p) {
  const amt = Number(p.amount) || 0;
  if (p.refType === 'sale') return p.direction === 'in' ? amt : -amt;
  if (p.refType === 'purchase') return p.direction === 'out' ? amt : -amt;
  return 0;
}

/* Builds per-document and per-party balances. O(n) over all records. */
export function buildLedger({ sales = [], purchases = [], payments = [], returns = [] }) {
  const live = payments.filter((p) => !p.voided);
  const payByRef = group(live, (p) => (p.refType && p.refId ? p.refType + ':' + p.refId : null));
  const retByRef = group(returns, (r) => r.kind + ':' + r.refId);

  function docView(doc, kind) {
    const pays = payByRef.get(kind + ':' + doc.id) || [];
    const rets = retByRef.get(kind + ':' + doc.id) || [];
    const cancelled = doc.status === 'cancelled';
    const returned = sumBy(rets, (r) => r.amount);
    const net = cancelled ? 0 : round2(Math.max(0, doc.total - returned));
    const paid = sumBy(pays, settles);
    const due = round2(net - paid);
    const returnedQty = {};
    for (const r of rets) for (const it of r.items) returnedQty[it.line] = (returnedQty[it.line] || 0) + it.qty;
    return {
      id: doc.id, doc, cancelled, returned, net, paid, due,
      balance: Math.max(0, due), refundDue: Math.max(0, -due),
      status: paymentStatus(net, paid, cancelled), payments: pays, returns: rets, returnedQty
    };
  }

  const saleViews = new Map(sales.map((s) => [s.id, docView(s, 'sale')]));
  const purchaseViews = new Map(purchases.map((p) => [p.id, docView(p, 'purchase')]));

  function partyTotals(views, partyKey) {
    const m = new Map();
    for (const v of views.values()) {
      const k = v.doc[partyKey];
      if (!k) continue;
      let t = m.get(k);
      if (!t) m.set(k, (t = { billed: 0, paid: 0, due: 0, refundDue: 0, openDocs: 0, oldestDue: null }));
      t.billed = round2(t.billed + v.net);
      t.paid = round2(t.paid + v.paid);
      t.due = round2(t.due + v.balance);
      t.refundDue = round2(t.refundDue + v.refundDue);
      if (v.balance > 0) {
        t.openDocs++;
        if (!t.oldestDue || v.doc.date < t.oldestDue) t.oldestDue = v.doc.date;
      }
    }
    return m;
  }

  return {
    saleViews,
    purchaseViews,
    customerTotals: partyTotals(saleViews, 'customerId'),
    supplierTotals: partyTotals(purchaseViews, 'supplierId')
  };
}

/* Open documents of a party, oldest first — used to allocate a lump-sum payment. */
export function openDocsOf(views, partyKey, partyId) {
  return [...views.values()]
    .filter((v) => v.doc[partyKey] === partyId && v.balance > 0)
    .sort((a, b) => (a.doc.date < b.doc.date ? -1 : a.doc.date > b.doc.date ? 1 : 0));
}

/* FIFO allocation of an amount across open documents. */
export function allocate(openViews, amount) {
  let left = round2(amount);
  const out = [];
  for (const v of openViews) {
    if (left <= 0) break;
    const take = round2(Math.min(left, v.balance));
    if (take > 0) { out.push({ id: v.id, amount: take }); left = round2(left - take); }
  }
  return { allocations: out, unallocated: left };
}

const inRange = (iso, from, to) => { const k = dayKey(iso); return k >= from && k <= to; };

/* Financial report for an inclusive range of Nepal calendar days. */
export function buildReport(data, ledger, from, to) {
  const { sales = [], purchases = [], payments = [], returns = [], expenses = [], products = [] } = data;
  const activeSales = sales.filter((s) => s.status !== 'cancelled' && inRange(s.date, from, to));
  const saleById = new Map(sales.map((s) => [s.id, s]));
  const saleReturns = returns.filter((r) => r.kind === 'sale' && inRange(r.date, from, to) && saleById.get(r.refId)?.status !== 'cancelled');

  const grossSales = sumBy(activeSales, (s) => s.total);
  const returnsAmount = sumBy(saleReturns, (r) => r.amount);
  const revenue = round2(grossSales - returnsAmount);

  let cogs = 0;
  let unknownCostLines = 0;
  for (const s of activeSales) {
    for (const it of s.items) {
      if (!(it.unitCost > 0)) unknownCostLines++;
      cogs += (it.qty || 0) * (it.unitCost || 0);
    }
  }
  for (const r of saleReturns) {
    if (!r.restock) continue;
    const s = saleById.get(r.refId);
    for (const it of r.items) cogs -= it.qty * (s?.items[it.line]?.unitCost || 0);
  }
  cogs = round2(cogs);
  const grossProfit = round2(revenue - cogs);

  const liveExpenses = expenses.filter((e) => !e.voided && inRange(e.date, from, to));
  const totalExpenses = sumBy(liveExpenses, (e) => e.amount);
  const netProfit = round2(grossProfit - totalExpenses);

  const activePurchases = purchases.filter((p) => p.status !== 'cancelled' && inRange(p.date, from, to));
  const purchaseReturns = returns.filter((r) => r.kind === 'purchase' && inRange(r.date, from, to));
  const totalPurchases = round2(sumBy(activePurchases, (p) => p.total) - sumBy(purchaseReturns, (r) => r.amount));

  const livePays = payments.filter((p) => !p.voided && inRange(p.at, from, to));
  const byMethod = (list) => {
    const o = { cash: 0, qr: 0, bank: 0 };
    for (const p of list) o[p.method] = round2((o[p.method] || 0) + p.amount);
    o.total = round2(o.cash + o.qr + o.bank);
    return o;
  };
  const collections = byMethod(livePays.filter((p) => p.refType === 'sale' && p.direction === 'in'));
  const refunds = byMethod(livePays.filter((p) => p.refType === 'sale' && p.direction === 'out'));
  const supplierPaid = byMethod(livePays.filter((p) => p.refType === 'purchase' && p.direction === 'out'));
  const supplierRefunds = byMethod(livePays.filter((p) => p.refType === 'purchase' && p.direction === 'in'));
  const expensePaid = byMethod(liveExpenses);

  /* Net money movement per method in the range (in − out). */
  const netFlow = {};
  for (const m of ['cash', 'qr', 'bank', 'total']) {
    netFlow[m] = round2(collections[m] + supplierRefunds[m] - refunds[m] - supplierPaid[m] - expensePaid[m]);
  }

  /* Day-by-day breakdown. */
  const days = new Map();
  const day = (k) => {
    let d = days.get(k);
    if (!d) days.set(k, (d = { key: k, invoices: 0, sales: 0, returns: 0, cash: 0, qr: 0, bank: 0, collected: 0, expenses: 0 }));
    return d;
  };
  for (const s of activeSales) { const d = day(dayKey(s.date)); d.invoices++; d.sales = round2(d.sales + s.total); }
  for (const r of saleReturns) { const d = day(dayKey(r.date)); d.returns = round2(d.returns + r.amount); }
  for (const p of livePays) {
    if (p.refType !== 'sale') continue;
    const d = day(dayKey(p.at));
    const signed = p.direction === 'in' ? p.amount : -p.amount;
    d[p.method] = round2(d[p.method] + signed);
    d.collected = round2(d.collected + signed);
  }
  for (const e of liveExpenses) { const d = day(dayKey(e.date)); d.expenses = round2(d.expenses + e.amount); }

  const expenseByCat = {};
  for (const e of liveExpenses) expenseByCat[e.category] = round2((expenseByCat[e.category] || 0) + e.amount);

  /* Top products by quantity sold. */
  const prod = new Map();
  for (const s of activeSales) {
    for (const it of s.items) {
      const k = it.productId || 'name:' + it.name;
      let p = prod.get(k);
      if (!p) prod.set(k, (p = { key: k, name: it.name, qty: 0, revenue: 0 }));
      p.qty += it.qty;
      p.revenue = round2(p.revenue + it.qty * effectiveUnitPrice(s, it));
    }
  }

  /* As-of-now balances (not range-limited). */
  let customerCredit = 0, customerRefundDue = 0, supplierDues = 0, supplierRefundDue = 0;
  for (const v of ledger.saleViews.values()) { customerCredit += v.balance; customerRefundDue += v.refundDue; }
  for (const v of ledger.purchaseViews.values()) { supplierDues += v.balance; supplierRefundDue += v.refundDue; }

  const active = products.filter((p) => !p.archived);
  const inventoryCost = sumBy(active, (p) => Math.max(0, p.qty) * (p.costPrice || 0));
  const inventoryRetail = sumBy(active, (p) => Math.max(0, p.qty) * (p.sellingPrice || 0));

  return {
    from, to,
    invoices: activeSales.length,
    grossSales, returnsAmount, revenue, cogs, grossProfit, totalExpenses, netProfit, unknownCostLines,
    totalPurchases,
    collections, refunds, supplierPaid, supplierRefunds, expensePaid, netFlow,
    creditGiven: round2(revenue - (collections.total - refunds.total)),
    customerCredit: round2(customerCredit), customerRefundDue: round2(customerRefundDue),
    supplierDues: round2(supplierDues), supplierRefundDue: round2(supplierRefundDue),
    inventoryCost, inventoryRetail,
    daily: [...days.values()].sort((a, b) => (a.key < b.key ? 1 : -1)),
    expenseByCat,
    topProducts: [...prod.values()].sort((a, b) => b.qty - a.qty).slice(0, 10)
  };
}

/* Net sales per month for the last n months ending at monthKey `endKey`. */
export function monthlySales(sales, returns, endKey, n = 12) {
  const keys = [];
  let [y, m] = endKey.split('-').map(Number);
  for (let i = 0; i < n; i++) {
    keys.unshift(y + '-' + String(m).padStart(2, '0'));
    m--; if (m === 0) { m = 12; y--; }
  }
  const totals = Object.fromEntries(keys.map((k) => [k, 0]));
  const saleById = new Map(sales.map((s) => [s.id, s]));
  for (const s of sales) {
    if (s.status === 'cancelled') continue;
    const k = monthKey(s.date);
    if (k in totals) totals[k] = round2(totals[k] + s.total);
  }
  for (const r of returns) {
    if (r.kind !== 'sale' || saleById.get(r.refId)?.status === 'cancelled') continue;
    const k = monthKey(r.date);
    if (k in totals) totals[k] = round2(totals[k] - r.amount);
  }
  return keys.map((k) => ({ key: k, value: totals[k] }));
}

/* Recomputes each product's quantity from its movement history and reports mismatches. */
export function stockIntegrity(products, movements) {
  const sums = new Map();
  for (const m of movements) sums.set(m.productId, (sums.get(m.productId) || 0) + m.qtyChange);
  const problems = [];
  for (const p of products) {
    const s = sums.get(p.id) || 0;
    if (s !== p.qty) problems.push({ id: p.id, label: p.sku, recorded: p.qty, fromHistory: s });
    if (p.qty < 0) problems.push({ id: p.id, label: p.sku, recorded: p.qty, fromHistory: s, negative: true });
  }
  return problems;
}
