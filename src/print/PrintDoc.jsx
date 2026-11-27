/* Printable documents. Rendered into .print-area (hidden on screen) right before window.print().
 * Note: these are ordinary invoices / receipts. They are NOT formatted or certified as IRD
 * (Inland Revenue Department, Nepal) tax invoices. */
import { useData } from '../state/data.jsx';
import { buildReport, STATUS_LABEL } from '../lib/ledger.js';
import { fmtDate, fmtDateTime, fmtDayKey, METHOD_SHORT, money2 as M, money, nowIso, productLabel, sumBy } from '../lib/utils.js';

function Head({ s, title, sub, compact }) {
  return (
    <div className={compact ? 't-head' : 'p-head'}>
      <div>
        <div className={compact ? 't-shop' : 'p-shop'}>{s.shopName}</div>
        <div className="p-shopsub">
          {[s.address, s.phone && 'Ph: ' + s.phone].filter(Boolean).join(' • ') || s.tagline}
          {s.pan && <><br />PAN: {s.pan}</>}
        </div>
      </div>
      <div className={compact ? 't-doc' : 'p-doc'}>
        <div className="p-doctitle">{title}</div>
        {sub && <div>{sub}</div>}
      </div>
    </div>
  );
}

function PayLines({ payments }) {
  if (!payments.length) return null;
  return (
    <div className="p-pays">
      {payments.map((p) => (
        <div key={p.id} className="p-trow">
          <span>{p.direction === 'out' ? 'Refund' : 'Paid'} • {METHOD_SHORT[p.method]} • {fmtDate(p.at)}{p.reference ? ' • ' + p.reference : ''}</span>
          <span>{p.direction === 'out' ? '− ' : ''}{M(p.amount)}</span>
        </div>
      ))}
    </div>
  );
}

function InvoiceA4({ s, v }) {
  const x = v.doc;
  return (
    <>
      <Head s={s} title={x.status === 'cancelled' ? 'Invoice (CANCELLED)' : 'Invoice'} sub={x.invoiceNo} />
      <div className="p-meta">
        <div><strong>Bill to:</strong> {x.customerName}{x.customerPhone ? ' • ' + x.customerPhone : ''}</div>
        <div><strong>Date:</strong> {fmtDateTime(x.date)}</div>
        <div><strong>Invoice No:</strong> {x.invoiceNo}</div>
        <div><strong>Served by:</strong> {x.createdByName || ''}</div>
      </div>
      <table className="p-table">
        <thead><tr><th>#</th><th>Item</th><th className="p-r">Qty</th><th className="p-r">Rate</th><th className="p-r">Amount</th></tr></thead>
        <tbody>
          {x.items.map((i, idx) => (
            <tr key={idx}><td>{idx + 1}</td><td>{i.name}{i.sku ? <span className="p-small"> ({i.sku})</span> : null}</td><td className="p-r">{i.qty}</td><td className="p-r">{M(i.unitPrice)}</td><td className="p-r">{M(i.qty * i.unitPrice)}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="p-totals">
        <div className="p-trow"><span>Subtotal</span><span>{M(x.subtotal)}</span></div>
        {x.discount > 0 && <div className="p-trow"><span>Discount{x.discountType === 'pct' ? ' (' + x.discountValue + '%)' : ''}</span><span>− {M(x.discount)}</span></div>}
        <div className="p-trow p-grand"><span>Total</span><span>{M(x.total)}</span></div>
        {v.returned > 0 && <div className="p-trow"><span>Returned</span><span>− {M(v.returned)}</span></div>}
        <PayLines payments={v.payments} />
        <div className="p-trow p-grand"><span>{v.refundDue > 0 ? 'Refund due' : 'Balance due'}</span><span>{M(v.refundDue > 0 ? v.refundDue : v.balance)}</span></div>
      </div>
      <div className="p-status">Payment status: {STATUS_LABEL[v.status]}</div>
      <div className="p-foot"><span>{s.invoiceFooter}</span><span className="p-sign">Authorised signature</span></div>
    </>
  );
}

function Thermal({ s, v }) {
  const x = v.doc;
  return (
    <div className="thermal">
      <div className="t-center">
        <div className="t-shop">{s.shopName}</div>
        {s.address && <div>{s.address}</div>}
        {s.phone && <div>Ph: {s.phone}</div>}
        {s.pan && <div>PAN: {s.pan}</div>}
        <div className="t-rule" />
        <div><strong>{x.status === 'cancelled' ? 'CANCELLED ' : ''}INVOICE {x.invoiceNo}</strong></div>
        <div>{fmtDateTime(x.date)}</div>
        <div>{x.customerName}{x.customerPhone ? ' • ' + x.customerPhone : ''}</div>
      </div>
      <div className="t-rule" />
      {x.items.map((i, idx) => (
        <div key={idx} className="t-item">
          <div>{i.name}</div>
          <div className="t-row"><span>{i.qty} × {M(i.unitPrice)}</span><span>{M(i.qty * i.unitPrice)}</span></div>
        </div>
      ))}
      <div className="t-rule" />
      <div className="t-row"><span>Subtotal</span><span>{M(x.subtotal)}</span></div>
      {x.discount > 0 && <div className="t-row"><span>Discount</span><span>− {M(x.discount)}</span></div>}
      <div className="t-row t-big"><span>TOTAL</span><span>{M(x.total)}</span></div>
      {v.returned > 0 && <div className="t-row"><span>Returned</span><span>− {M(v.returned)}</span></div>}
      {v.payments.map((p) => (
        <div key={p.id} className="t-row"><span>{p.direction === 'out' ? 'Refund' : 'Paid'} {METHOD_SHORT[p.method]}</span><span>{M(p.amount)}</span></div>
      ))}
      <div className="t-row t-big"><span>{v.refundDue > 0 ? 'REFUND DUE' : 'BALANCE'}</span><span>{M(v.refundDue > 0 ? v.refundDue : v.balance)}</span></div>
      <div className="t-rule" />
      <div className="t-center">{STATUS_LABEL[v.status]}<br />{s.invoiceFooter}</div>
    </div>
  );
}

function PurchaseDoc({ s, v }) {
  const x = v.doc;
  return (
    <>
      <Head s={s} title="Purchase record" sub={x.purchaseNo} />
      <div className="p-meta">
        <div><strong>Supplier:</strong> {x.supplierName}</div>
        <div><strong>Date:</strong> {fmtDate(x.date)}</div>
        <div><strong>Supplier bill no:</strong> {x.supplierInvoiceNo || '—'}</div>
        <div><strong>Status:</strong> {x.status === 'cancelled' ? 'Cancelled' : STATUS_LABEL[v.status]}</div>
      </div>
      <table className="p-table">
        <thead><tr><th>#</th><th>Item</th><th className="p-r">Qty</th><th className="p-r">Cost</th><th className="p-r">Amount</th></tr></thead>
        <tbody>{x.items.map((i, idx) => <tr key={idx}><td>{idx + 1}</td><td>{i.name}</td><td className="p-r">{i.qty}</td><td className="p-r">{M(i.unitCost)}</td><td className="p-r">{M(i.qty * i.unitCost)}</td></tr>)}</tbody>
      </table>
      <div className="p-totals">
        <div className="p-trow"><span>Subtotal</span><span>{M(x.subtotal)}</span></div>
        {x.discount > 0 && <div className="p-trow"><span>Discount</span><span>− {M(x.discount)}</span></div>}
        <div className="p-trow p-grand"><span>Total</span><span>{M(x.total)}</span></div>
        {v.returned > 0 && <div className="p-trow"><span>Returned</span><span>− {M(v.returned)}</span></div>}
        <PayLines payments={v.payments} />
        <div className="p-trow p-grand"><span>Balance owed to supplier</span><span>{M(v.balance)}</span></div>
      </div>
    </>
  );
}

function StockSheet({ s, products, showCost }) {
  const list = products.filter((p) => !p.archived).sort((a, b) => String(a.size).localeCompare(String(b.size), undefined, { numeric: true }) || String(a.brand).localeCompare(String(b.brand)));
  const units = list.reduce((a, p) => a + p.qty, 0);
  return (
    <>
      <Head s={s} title="Stock Sheet" sub={list.length + ' products • ' + units + ' units'} />
      <table className="p-table">
        <thead><tr><th>S.N.</th><th>SKU</th><th>Product</th><th>Rack</th><th className="p-r">Stock</th><th className="p-r">Min</th>{showCost && <th className="p-r">Value (cost)</th>}<th>Status</th></tr></thead>
        <tbody>
          {list.map((p, i) => (
            <tr key={p.id}><td>{i + 1}</td><td>{p.sku}</td><td><strong>{productLabel(p)}</strong></td><td>{p.rack || '—'}</td><td className="p-r">{p.qty}</td><td className="p-r">{p.minStock}</td>
              {showCost && <td className="p-r">{M(p.qty * (p.costPrice || 0))}</td>}
              <td>{p.qty <= 0 ? 'Out of stock' : p.qty <= p.minStock ? 'Low' : 'OK'}</td></tr>
          ))}
        </tbody>
      </table>
      {showCost && <div className="p-totals"><div className="p-trow p-grand"><span>Stock value at cost</span><span>{M(sumBy(list, (p) => p.qty * (p.costPrice || 0)))}</span></div></div>}
    </>
  );
}

function Statement({ s, party, partyType, views }) {
  const docs = [...views.values()].filter((v) => v.doc[partyType === 'customer' ? 'customerId' : 'supplierId'] === party.id && !v.cancelled)
    .sort((a, b) => (a.doc.date < b.doc.date ? -1 : 1));
  const open = docs.filter((v) => v.balance > 0);
  return (
    <>
      <Head s={s} title={partyType === 'customer' ? 'Customer Statement' : 'Supplier Statement'} sub={party.name} />
      <div className="p-meta">
        <div><strong>Name:</strong> {party.name}</div>
        <div><strong>Phone:</strong> {party.phone || '—'}</div>
        <div><strong>Address:</strong> {party.address || '—'}</div>
        {party.pan && <div><strong>PAN:</strong> {party.pan}</div>}
      </div>
      <table className="p-table">
        <thead><tr><th>Bill</th><th>Date</th><th className="p-r">Amount</th><th className="p-r">Paid</th><th className="p-r">Balance</th></tr></thead>
        <tbody>
          {open.map((v) => (
            <tr key={v.id}><td>{v.doc.invoiceNo || v.doc.purchaseNo}</td><td>{fmtDate(v.doc.date)}</td><td className="p-r">{M(v.net)}</td><td className="p-r">{M(v.paid)}</td><td className="p-r">{M(v.balance)}</td></tr>
          ))}
          {!open.length && <tr><td colSpan="5">No outstanding bills.</td></tr>}
        </tbody>
      </table>
      <div className="p-totals"><div className="p-trow p-grand"><span>Total outstanding</span><span>{M(sumBy(open, (v) => v.balance))}</span></div></div>
      <div className="p-foot"><span>{partyType === 'customer' ? 'Please settle the outstanding amount at your earliest convenience.' : ''}</span><span className="p-sign">Authorised signature</span></div>
    </>
  );
}

function Receipt({ s, payments }) {
  const p0 = payments[0];
  const total = sumBy(payments, (p) => p.amount);
  return (
    <>
      <Head s={s} title={p0.direction === 'in' ? 'Payment Receipt' : 'Payment Voucher'} sub={p0.receiptNo} />
      <div className="p-meta">
        <div><strong>{p0.direction === 'in' ? 'Received from' : 'Paid to'}:</strong> {p0.partyName}</div>
        <div><strong>Date:</strong> {fmtDateTime(p0.at)}</div>
        <div><strong>Method:</strong> {METHOD_SHORT[p0.method]}{p0.reference ? ' • Ref ' + p0.reference : ''}</div>
        <div><strong>Recorded by:</strong> {p0.createdByName}</div>
      </div>
      <table className="p-table">
        <thead><tr><th>Applied to</th><th className="p-r">Amount</th></tr></thead>
        <tbody>{payments.map((p) => <tr key={p.id}><td>{p.refNo}</td><td className="p-r">{M(p.amount)}</td></tr>)}</tbody>
      </table>
      <div className="p-totals"><div className="p-trow p-grand"><span>Total</span><span>{M(total)}</span></div></div>
      {p0.voided && <div className="p-status">VOIDED — {p0.voidReason}</div>}
      <div className="p-foot"><span>{s.invoiceFooter}</span><span className="p-sign">Authorised signature</span></div>
    </>
  );
}

function DuesSheet({ s, customers, totals }) {
  const rows = customers.map((c) => ({ c, t: totals.get(c.id) })).filter((r) => r.t?.due > 0).sort((a, b) => b.t.due - a.t.due);
  return (
    <>
      <Head s={s} title="Customer Dues" sub={rows.length + ' customers'} />
      <table className="p-table">
        <thead><tr><th>Customer</th><th>Phone</th><th className="p-r">Open bills</th><th>Oldest</th><th className="p-r">Due</th></tr></thead>
        <tbody>{rows.map(({ c, t }) => <tr key={c.id}><td>{c.name}</td><td>{c.phone}</td><td className="p-r">{t.openDocs}</td><td>{fmtDate(t.oldestDue)}</td><td className="p-r">{M(t.due)}</td></tr>)}</tbody>
      </table>
      <div className="p-totals"><div className="p-trow p-grand"><span>Total customer credit</span><span>{M(sumBy(rows, (r) => r.t.due))}</span></div></div>
    </>
  );
}

function ReportDoc({ s, r }) {
  const Row = ({ k, v, b }) => <div className={'p-trow' + (b ? ' p-grand' : '')}><span>{k}</span><span>{v}</span></div>;
  return (
    <>
      <Head s={s} title="Business Report" sub={fmtDayKey(r.from) + (r.from !== r.to ? ' – ' + fmtDayKey(r.to) : '')} />
      <div className="p-cols">
        <div>
          <div className="p-h2">Sales & profit (billed)</div>
          <Row k={'Gross sales (' + r.invoices + ' invoices)'} v={M(r.grossSales)} />
          <Row k="Less returns" v={'− ' + M(r.returnsAmount)} />
          <Row k="Net sales revenue" v={M(r.revenue)} b />
          <Row k="Cost of goods sold" v={'− ' + M(r.cogs)} />
          <Row k="Gross profit" v={M(r.grossProfit)} b />
          <Row k="Expenses" v={'− ' + M(r.totalExpenses)} />
          <Row k="Net profit" v={M(r.netProfit)} b />
        </div>
        <div>
          <div className="p-h2">Money actually received</div>
          <Row k="Cash collected" v={M(r.collections.cash)} />
          <Row k="QR collected" v={M(r.collections.qr)} />
          <Row k="Bank collected" v={M(r.collections.bank)} />
          <Row k="Refunds paid" v={'− ' + M(r.refunds.total)} />
          <Row k="Net collections" v={M(r.collections.total - r.refunds.total)} b />
          <div className="p-h2">Balances (as of today)</div>
          <Row k="Customer credit outstanding" v={M(r.customerCredit)} />
          <Row k="Supplier dues" v={M(r.supplierDues)} />
          <Row k="Purchases in period" v={M(r.totalPurchases)} />
          <Row k="Inventory value (cost)" v={M(r.inventoryCost)} />
        </div>
      </div>
      {r.unknownCostLines > 0 && <p className="p-small">Note: {r.unknownCostLines} sold line(s) have no recorded purchase cost; profit for those lines is overstated.</p>}
      <div className="p-h2">Day by day</div>
      <table className="p-table">
        <thead><tr><th>Date</th><th className="p-r">Bills</th><th className="p-r">Sales</th><th className="p-r">Returns</th><th className="p-r">Cash</th><th className="p-r">QR</th><th className="p-r">Bank</th><th className="p-r">Expenses</th></tr></thead>
        <tbody>{r.daily.map((d) => <tr key={d.key}><td>{fmtDayKey(d.key)}</td><td className="p-r">{d.invoices}</td><td className="p-r">{money(d.sales)}</td><td className="p-r">{money(d.returns)}</td><td className="p-r">{money(d.cash)}</td><td className="p-r">{money(d.qr)}</td><td className="p-r">{money(d.bank)}</td><td className="p-r">{money(d.expenses)}</td></tr>)}</tbody>
      </table>
    </>
  );
}

export default function PrintDoc({ doc }) {
  const { data, ledger } = useData();
  if (!doc || !data) return null;
  const s = data.settings;
  let body = null;
  let page = '@page{size:A4;margin:12mm}';

  if (doc.kind === 'invoice') {
    const v = ledger.saleViews.get(doc.id);
    if (!v) return null;
    if (doc.format === 'thermal') {
      page = '@page{size:' + (s.receiptWidth === '58' ? '58mm' : '80mm') + ' auto;margin:2mm}';
      body = <Thermal s={s} v={v} />;
    } else body = <InvoiceA4 s={s} v={v} />;
  } else if (doc.kind === 'purchase') {
    const v = ledger.purchaseViews.get(doc.id);
    if (v) body = <PurchaseDoc s={s} v={v} />;
  } else if (doc.kind === 'stock') {
    body = <StockSheet s={s} products={data.products} showCost={doc.showCost} />;
  } else if (doc.kind === 'statement') {
    const party = (doc.partyType === 'customer' ? data.customers : data.suppliers).find((x) => x.id === doc.id);
    if (party) body = <Statement s={s} party={party} partyType={doc.partyType} views={doc.partyType === 'customer' ? ledger.saleViews : ledger.purchaseViews} />;
  } else if (doc.kind === 'receipt') {
    const ps = data.payments.filter((p) => p.receiptNo === doc.receiptNo);
    if (ps.length) body = <Receipt s={s} payments={ps} />;
  } else if (doc.kind === 'dues') {
    body = <DuesSheet s={s} customers={data.customers} totals={ledger.customerTotals} />;
  } else if (doc.kind === 'report') {
    body = <ReportDoc s={s} r={buildReport(data, ledger, doc.from, doc.to)} />;
  }
  if (!body) return null;
  return (
    <>
      <style>{'@media print{' + page + '}'}</style>
      {body}
      {doc.format !== 'thermal' && <p className="p-small p-printed">Printed {fmtDateTime(nowIso())} (Nepal time) • Amounts in NPR</p>}
    </>
  );
}
