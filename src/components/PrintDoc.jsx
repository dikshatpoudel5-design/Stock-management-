import { fmt, itemsText, ledgerOf, money as M, sortStock, sum, totals, viewSale } from '../lib/utils.js';

function Bill({ sale: x }) {
  return (
    <>
      <div className="p-meta">
        <div><strong>Bill No:</strong> {x.billNo}</div>
        <div><strong>Date:</strong> {fmt(x.date)}</div>
        <div><strong>Customer:</strong> {x.customer}</div>
        <div><strong>Sale type:</strong> {x.type === 'bulk' ? 'Bulk order' : 'Single sale'}</div>
      </div>
      <div className="p-tbl">
        <div className="p-tr p-th c-bill"><span>#</span><span>Item</span><span className="p-r">Qty</span><span className="p-r">Unit Price</span><span className="p-r">Amount</span></div>
        {x.items.map((i, idx) => (
          <div key={idx} className="p-tr c-bill">
            <span>{idx + 1}</span><span>{i.name}</span><span className="p-r">{i.qty}</span><span className="p-r">{M(i.unit)}</span><span className="p-r">{M(i.qty * i.unit)}</span>
          </div>
        ))}
      </div>
      <div className="p-totals">
        <div className="p-trow"><span>Subtotal</span><span>{M(x.subtotal)}</span></div>
        <div className="p-trow"><span>Discount ({x.discountPct || 0}%)</span><span>− {M(x.discount)}</span></div>
        <div className="p-trow p-grand"><span>Total</span><span>{M(x.total)}</span></div>
      </div>
      <div className="p-status">
        Payment: {x.status === 'due'
          ? 'NOT PAID (DUE) — ' + M(x.total) + ' pending'
          : 'PAID by ' + (x.method === 'online' ? 'Online / Bank' : 'Cash') + ' on ' + fmt(x.paidAt)}
      </div>
      <div className="p-foot"><span>Thank you for your business.</span><span className="p-sign">Authorised signature</span></div>
    </>
  );
}

function StockSheet({ stock }) {
  const out = stock.filter((t) => !(t.qty > 0)).length;
  return (
    <>
      <div className="p-meta">
        <div><strong>Tyre models:</strong> {stock.length}</div>
        <div><strong>Units in stock:</strong> {stock.reduce((a, t) => a + (t.qty || 0), 0)}</div>
        <div><strong>Available models:</strong> {stock.length - out}</div>
        <div><strong>Out of stock:</strong> {out}</div>
      </div>
      <div className="p-tbl">
        <div className="p-tr p-th c-stock"><span>S.N.</span><span>Tyre Size</span><span>Brand</span><span>Rack Number</span><span className="p-r">Stock</span><span>Status</span></div>
        {sortStock(stock).map((t, idx) => (
          <div key={t.id} className="p-tr c-stock">
            <span>{idx + 1}</span><span><strong>{t.size}</strong></span><span>{t.brand || '—'}</span><span>{t.rack}</span>
            <span className="p-r">{t.qty}</span><span>{t.qty > 0 ? 'Available' : 'Out of stock'}</span>
          </div>
        ))}
      </div>
    </>
  );
}

function Statement({ group: g }) {
  return (
    <>
      <div className="p-meta">
        <div><strong>Customer:</strong> {g.customer}</div>
        <div><strong>Unpaid bills:</strong> {g.list.length}</div>
      </div>
      <div className="p-tbl">
        <div className="p-tr p-th c-stmt"><span>Bill No</span><span>Date</span><span>Items</span><span className="p-r">Amount Due</span></div>
        {g.list.map((x) => (
          <div key={x.id} className="p-tr c-stmt">
            <span>{x.billNo}</span><span>{fmt(x.date)}</span><span>{itemsText(x)}</span><span className="p-r">{M(x.total)}</span>
          </div>
        ))}
      </div>
      <div className="p-totals"><div className="p-trow p-grand"><span>Total Pending Due</span><span>{M(sum(g.list))}</span></div></div>
      <div className="p-foot"><span>Please settle the pending amount at your earliest convenience.</span><span className="p-sign">Authorised signature</span></div>
    </>
  );
}

function PaymentSheet({ sales }) {
  const T = totals(sales);
  const L = ledgerOf(T.due).ledger;
  return (
    <>
      <div className="p-h2">Summary</div>
      <div className="p-tbl">
        <div className="p-tr p-th c-sum"><span>Category</span><span className="p-r">Bills</span><span className="p-r">Amount</span></div>
        <div className="p-tr c-sum"><span>Paid (Cash)</span><span className="p-r">{T.cash.length}</span><span className="p-r">{M(sum(T.cash))}</span></div>
        <div className="p-tr c-sum"><span>Paid (Online / Bank)</span><span className="p-r">{T.online.length}</span><span className="p-r">{M(sum(T.online))}</span></div>
        <div className="p-tr c-sum">
          <span><strong>Total Paid Combined</strong></span>
          <span className="p-r">{T.cash.length + T.online.length}</span>
          <span className="p-r"><strong>{M(sum(T.cash) + sum(T.online))}</strong></span>
        </div>
        <div className="p-tr c-sum">
          <span><strong>Not Paid (Pending Due)</strong> — {L.length}{L.length === 1 ? ' customer' : ' customers'}</span>
          <span className="p-r">{T.due.length}</span>
          <span className="p-r"><strong>{M(sum(T.due))}</strong></span>
        </div>
      </div>

      <div className="p-h2">Due Ledger — Who Didn’t Pay</div>
      {L.length === 0 ? <p>No pending dues.</p> : (
        <div className="p-tbl">
          <div className="p-tr p-th c-ledg"><span>Customer</span><span className="p-r">Bills</span><span>Unpaid Items</span><span className="p-r">Due</span></div>
          {L.map((g) => (
            <div key={g.key} className="p-tr c-ledg">
              <span><strong>{g.customer}</strong></span><span className="p-r">{g.count}</span><span>{g.itemsJoined}</span><span className="p-r">{g.total}</span>
            </div>
          ))}
        </div>
      )}

      <div className="p-h2">All Transactions</div>
      <div className="p-tbl">
        <div className="p-tr p-th c-pay"><span>Bill</span><span>Date</span><span>Customer</span><span>Items</span><span className="p-r">Amount</span><span>Status</span></div>
        {sales.map(viewSale).map((x) => (
          <div key={x.id} className="p-tr c-pay">
            <span>{x.billNo}</span><span>{x.when}</span><span>{x.customer}</span><span>{x.itemsText}</span><span className="p-r">{x.total}</span>
            <span>{x.statusLabel}<br /><span className="p-small">{x.paidWhen}</span></span>
          </div>
        ))}
      </div>
    </>
  );
}

export default function PrintDoc({ doc, stock, sales }) {
  if (!doc) return null;
  let title, subtitle, body;

  if (doc.kind === 'bill') {
    const sale = sales.find((y) => y.id === doc.saleId);
    if (!sale) return null;
    title = sale.status === 'due' ? 'Invoice' : 'Receipt';
    subtitle = sale.billNo;
    body = <Bill sale={sale} />;
  } else if (doc.kind === 'stock') {
    title = 'Stock Sheet';
    subtitle = stock.length + ' tyre models';
    body = <StockSheet stock={stock} />;
  } else if (doc.kind === 'statement') {
    const group = ledgerOf(totals(sales).due).groups[doc.key];
    if (!group) return null;
    title = 'Due Statement';
    subtitle = group.customer;
    body = <Statement group={group} />;
  } else if (doc.kind === 'payments') {
    title = 'Payment Sheet';
    subtitle = sales.length + ' transactions';
    body = <PaymentSheet sales={sales} />;
  } else {
    return null;
  }

  return (
    <>
      <div className="p-head">
        <div><div className="p-shop">Kheral Impourium</div><div className="p-shopsub">Tyre Stock &amp; Sales</div></div>
        <div className="p-doc"><div className="p-doctitle">{title}</div><div>{subtitle}</div></div>
      </div>
      {body}
      <p className="p-small" style={{ marginTop: '16pt' }}>Printed {fmt(new Date().toISOString())} • All amounts in NPR</p>
    </>
  );
}
