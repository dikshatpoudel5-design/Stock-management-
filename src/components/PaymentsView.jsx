import { useState } from 'react';
import { Chips, SearchBox, Stat } from './ui.jsx';
import { PrintIcon } from './icons.jsx';
import SaleActions from './SaleActions.jsx';
import { bills, ledgerOf, matchSale, money, sum, tokensOf, totals, viewSale } from '../lib/utils.js';

const FILTERS = {
  all: () => true,
  cash: (x) => x.status === 'paid' && x.method === 'cash',
  online: (x) => x.status === 'paid' && x.method === 'online',
  due: (x) => x.status === 'due'
};

export default function PaymentsView({ sales, onMarkPaid, onPrintBill, onSettleAll, onPrintStatement, onPrint }) {
  const [pFilter, setPFilter] = useState('all');
  const [pq, setPq] = useState('');

  const T = totals(sales);
  const L = ledgerOf(T.due).ledger;
  const tokens = tokensOf(pq);
  const rows = sales.filter(FILTERS[pFilter]).filter((x) => matchSale(x, tokens)).map(viewSale);

  return (
    <section className="stack" aria-labelledby="pay-h">
      <div className="sec-head">
        <div className="stack-sm">
          <h1 id="pay-h" className="h sec-title">Payment Sheet &amp; Due Ledger</h1>
          <p className="muted">Live totals from every saved bill.</p>
        </div>
        <button type="button" className="btn btn-ghost" onClick={onPrint}><PrintIcon />Print Payment Sheet</button>
      </div>

      <div className="stats4">
        <Stat cls="stat-cash" k="Paid (Cash)" v={money(sum(T.cash))} n={bills(T.cash.length)} />
        <Stat cls="stat-online" k="Paid (Online / Bank)" v={money(sum(T.online))} n={bills(T.online.length)} />
        <Stat cls="stat-all" k="Total Paid Combined" v={money(sum(T.cash) + sum(T.online))} n={bills(T.cash.length + T.online.length)} />
        <Stat cls="stat-due" k="Not Paid (Pending Due)" v={money(sum(T.due))} n={L.length + (L.length === 1 ? ' customer' : ' customers')} />
      </div>

      <div className="stack-sm">
        <h2 className="h sub-title">Who Didn’t Pay — Credit Ledger</h2>
        {L.length === 0 && <div className="card empty"><p className="muted">No pending dues. Every bill is paid.</p></div>}
        <div className="ledger">
          {L.map((g) => (
            <article key={g.key} className="card ledger-card stat-due">
              <div className="tyre-top">
                <div>
                  <div className="h sub-title">{g.customer}</div>
                  <div className="muted sm">{g.billsText}</div>
                </div>
                <span className="badge badge-due">Due</span>
              </div>
              <div className="ledger-amt h">{g.total}</div>
              <ul className="ledger-items">
                {g.items.map((it, i) => <li key={i}>{it}</li>)}
              </ul>
              <div className="row">
                <button type="button" className="btn btn-green btn-sm" onClick={() => onSettleAll(g.key)}>Settle All</button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => onPrintStatement(g.key)}>Print Statement</button>
              </div>
            </article>
          ))}
        </div>
      </div>

      <div className="stack-sm">
        <h2 className="h sub-title">Payment Sheet</h2>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <Chips
            label="Filter transactions"
            value={pFilter}
            onChange={setPFilter}
            options={[
              ['all', 'All', sales.length],
              ['cash', 'Paid (Cash)', T.cash.length],
              ['online', 'Paid (Online/Bank)', T.online.length],
              ['due', 'Not Paid (Due)', T.due.length]
            ]}
          />
          <SearchBox id="p-search" value={pq} onChange={setPq} placeholder="Search customer or tyre" label="Search transactions" style={{ flex: '1 1 260px', maxWidth: 380 }} />
        </div>
        <div className="tbl-box">
          <div className="tbl">
            <div className="tr th">
              <span>Bill</span><span>Date</span><span>Customer</span><span>Items</span><span className="num">Amount</span><span>Status</span><span>Actions</span>
            </div>
            {rows.map((x) => (
              <div key={x.id} className="tr">
                <span><strong>{x.billNo}</strong></span>
                <span className="sm">{x.when}</span>
                <span>{x.customer}</span>
                <span className="sm">{x.itemsText}</span>
                <span className="num"><strong>{x.total}</strong></span>
                <span><span className={x.statusCls}>{x.statusLabel}</span><br /><span className="muted sm">{x.paidWhen}</span></span>
                <span className="row"><SaleActions sale={x} onMarkPaid={onMarkPaid} onPrintBill={onPrintBill} /></span>
              </div>
            ))}
            {rows.length === 0 && <div className="empty"><p className="muted">No transactions match.</p></div>}
          </div>
        </div>
      </div>
    </section>
  );
}
