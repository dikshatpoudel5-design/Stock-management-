import { useMemo, useState } from 'react';
import { Chips, Empty, PageHead, SearchBox, Stat, useShowMore } from '../components/ui.jsx';
import { PrintIcon } from '../components/icons.jsx';
import { useData } from '../state/data.jsx';
import { useSession } from '../state/session.js';
import { usePrint } from '../print/printing.js';
import { buildReport } from '../lib/ledger.js';
import { dayKey, fmtDate, fmtDateTime, fmtDayKey, matches, METHOD_SHORT, money, sumBy, todayKey, tokensOf } from '../lib/utils.js';
import { DateRange } from './Sales.jsx';

const KIND = {
  cin: (p) => p.refType === 'sale' && p.direction === 'in',
  cout: (p) => p.refType === 'sale' && p.direction === 'out',
  sout: (p) => p.refType === 'purchase' && p.direction === 'out',
  sin: (p) => p.refType === 'purchase' && p.direction === 'in'
};
const KIND_LABEL = (p) => (KIND.cin(p) ? 'Customer payment' : KIND.cout(p) ? 'Refund to customer' : KIND.sout(p) ? 'Paid to supplier' : 'Refund from supplier');

function DailyClosing() {
  const { data, ledger } = useData();
  const { can } = useSession();
  const print = usePrint();
  const [day, setDay] = useState(todayKey);
  const r = useMemo(() => buildReport(data, ledger, day, day), [data, ledger, day]);
  const showSupplier = can('purchases.pay');
  const showExp = can('expenses.view');
  const pays = data.payments.filter((p) => !p.voided && dayKey(p.at) === day && (showSupplier || p.refType === 'sale'));
  const exps = showExp ? data.expenses.filter((e) => !e.voided && dayKey(e.date) === day) : [];
  const Row = ({ k, o, neg }) => (
    <tr><th scope="row">{k}</th>{['cash', 'qr', 'bank', 'total'].map((m) => <td key={m} className="num">{neg && o[m] ? '−' : ''}{money(o[m])}</td>)}</tr>
  );
  return (
    <div className="stack">
      <div className="row">
        <input className="input input-date" type="date" aria-label="Day" value={day} max={todayKey()} onChange={(e) => e.target.value && setDay(e.target.value)} />
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDay(todayKey())}>Today</button>
        {can('reports.view') && <button type="button" className="btn btn-ghost btn-sm" onClick={() => print({ kind: 'report', from: day, to: day })}><PrintIcon />Print day report</button>}
      </div>
      <div className="stats4">
        <Stat cls="stat-cash" k="Cash collected" v={money(r.collections.cash)} />
        <Stat cls="stat-online" k="QR collected" v={money(r.collections.qr)} />
        <Stat cls="stat-all" k="Bank collected" v={money(r.collections.bank)} />
        <Stat cls="stat-due" k="Sales billed today" v={money(r.revenue)} n={'Credit given ' + money(Math.max(0, r.creditGiven))} />
      </div>
      <div className="tbl-wrap">
        <table className="rtable rtable-fixed">
          <caption className="label">Money in and out — {fmtDayKey(day)}</caption>
          <thead><tr><th>Item</th><th className="num">Cash</th><th className="num">QR</th><th className="num">Bank</th><th className="num">Total</th></tr></thead>
          <tbody>
            <Row k="Received from customers" o={r.collections} />
            <Row k="Refunds to customers" o={r.refunds} neg />
            {showSupplier && <Row k="Paid to suppliers" o={r.supplierPaid} neg />}
            {showSupplier && <Row k="Refunds from suppliers" o={r.supplierRefunds} />}
            {showExp && <Row k="Expenses paid" o={r.expensePaid} neg />}
            {showSupplier && showExp && <tr className="row-total"><th scope="row">Net change</th>{['cash', 'qr', 'bank', 'total'].map((m) => <td key={m} className="num"><strong>{money(r.netFlow[m])}</strong></td>)}</tr>}
          </tbody>
        </table>
      </div>
      <p className="muted sm">Use the Cash column to check the cash drawer at closing: opening cash + net cash change should equal the cash counted.</p>
      {pays.length + exps.length === 0 ? <Empty>No money movements on this day.</Empty> : (
        <div className="tbl-wrap">
          <table className="rtable">
            <thead><tr><th>Time</th><th>Type</th><th>Party / bill</th><th>Method</th><th className="num">In</th><th className="num">Out</th></tr></thead>
            <tbody>
              {pays.map((p) => (
                <tr key={p.id}>
                  <td data-label="Time" className="sm">{fmtDateTime(p.at)}</td>
                  <td data-label="Type">{KIND_LABEL(p)}</td>
                  <td data-label="Party">{p.partyName} • <a href={'#/' + (p.refType === 'sale' ? 'sales' : 'purchases') + '/' + p.refId}>{p.refNo}</a></td>
                  <td data-label="Method">{METHOD_SHORT[p.method]}{p.reference ? <span className="muted sm"> {p.reference}</span> : null}</td>
                  <td data-label="In" className="num ok-text">{p.direction === 'in' ? money(p.amount) : ''}</td>
                  <td data-label="Out" className="num due-text">{p.direction === 'out' ? money(p.amount) : ''}</td>
                </tr>
              ))}
              {exps.map((e) => (
                <tr key={e.id}>
                  <td data-label="Time" className="sm">{fmtDate(e.date)}</td>
                  <td data-label="Type">Expense: {e.category}</td>
                  <td data-label="Party">{e.paidTo || '—'} <span className="muted sm">{e.note}</span></td>
                  <td data-label="Method">{METHOD_SHORT[e.method]}</td>
                  <td data-label="In" className="num" />
                  <td data-label="Out" className="num due-text">{money(e.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function AllPayments() {
  const { data } = useData();
  const { can } = useSession();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('all');
  const [method, setMethod] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const toks = tokensOf(q);
  const visible = data.payments.filter((p) => can('purchases.pay') || p.refType === 'sale');
  const rows = visible.filter((p) => (kind === 'all' || (kind === 'void' ? p.voided : KIND[kind](p) && !p.voided)) && (method === 'all' || p.method === method))
    .filter((p) => (!from || dayKey(p.at) >= from) && (!to || dayKey(p.at) <= to))
    .filter((p) => matches(p.receiptNo + ' ' + p.refNo + ' ' + p.partyName + ' ' + p.reference + ' ' + p.note, toks));
  const [shown, more] = useShowMore(rows, 60);
  const live = rows.filter((p) => !p.voided);
  return (
    <div className="stack">
      <div className="card pad stack-sm">
        <SearchBox id="pay-search" value={q} onChange={setQ} placeholder="Search receipt, bill, name or reference" label="Search payments" />
        <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
        <Chips label="Type" value={kind} onChange={setKind} options={[['all', 'All'], ['cin', 'From customers'], ['cout', 'Customer refunds'], ...(can('purchases.pay') ? [['sout', 'To suppliers'], ['sin', 'Supplier refunds']] : []), ['void', 'Voided']]} />
        <Chips label="Method" value={method} onChange={setMethod} options={[['all', 'All methods'], ['cash', 'Cash'], ['qr', 'QR'], ['bank', 'Bank']]} />
      </div>
      <p className="muted sm">{rows.length} payments • in {money(sumBy(live.filter((p) => p.direction === 'in'), (p) => p.amount))} • out {money(sumBy(live.filter((p) => p.direction === 'out'), (p) => p.amount))}</p>
      {rows.length === 0 ? <Empty>No payments match.</Empty> : (
        <div className="tbl-wrap">
          <table className="rtable">
            <thead><tr><th>Receipt</th><th>Date</th><th>Type</th><th>Party</th><th>Bill</th><th>Method / ref</th><th className="num">Amount</th><th>By</th></tr></thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id} className={p.voided ? 'row-muted' : ''}>
                  <td data-label="Receipt" className="mono">{p.receiptNo}{p.voided && <span className="badge badge-muted">Void</span>}</td>
                  <td data-label="Date" className="sm">{fmtDateTime(p.at)}</td>
                  <td data-label="Type">{KIND_LABEL(p)}</td>
                  <td data-label="Party">{p.partyName}</td>
                  <td data-label="Bill"><a href={'#/' + (p.refType === 'sale' ? 'sales' : 'purchases') + '/' + p.refId}>{p.refNo}</a></td>
                  <td data-label="Method">{METHOD_SHORT[p.method]} <span className="muted sm">{p.reference}</span></td>
                  <td data-label="Amount" className={'num ' + (p.direction === 'in' ? 'ok-text' : 'due-text')}><strong>{p.direction === 'in' ? '+' : '−'}{money(p.amount)}</strong></td>
                  <td data-label="By" className="sm">{p.createdByName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {more}
    </div>
  );
}

function DuesLedger() {
  const { data, ledger } = useData();
  const print = usePrint();
  const rows = data.customers.map((c) => ({ c, t: ledger.customerTotals.get(c.id) })).filter((r) => r.t?.due > 0).sort((a, b) => b.t.due - a.t.due);
  return (
    <div className="stack">
      <div className="row between">
        <p className="muted">Customers with unpaid balances, largest first. Open a customer to receive a payment (applied to their oldest bills first).</p>
        <button type="button" className="btn btn-ghost" onClick={() => print({ kind: 'dues' })}><PrintIcon />Print dues list</button>
      </div>
      {rows.length === 0 ? <Empty>No pending dues. Every bill is paid.</Empty> : (
        <div className="ledger">
          {rows.map(({ c, t }) => {
            const open = [...ledger.saleViews.values()].filter((v) => v.doc.customerId === c.id && v.balance > 0);
            return (
              <article key={c.id} className="card ledger-card stat-due">
                <div className="row between">
                  <div><a className="h sub-title strong-link" href={'#/customers/' + c.id}>{c.name}</a><div className="muted sm">{c.phone || 'no phone'} • {t.openDocs} unpaid bill(s)</div></div>
                  <span className="badge badge-due">Due</span>
                </div>
                <div className="ledger-amt h">{money(t.due)}</div>
                <ul className="ledger-items">{open.map((v) => <li key={v.id}><a href={'#/sales/' + v.id}>{v.doc.invoiceNo}</a> • {fmtDate(v.doc.date)} • {money(v.balance)}</li>)}</ul>
                <div className="row">
                  <a className="btn btn-green btn-sm" href={'#/customers/' + c.id}>Receive payment</a>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => print({ kind: 'statement', partyType: 'customer', id: c.id })}>Print statement</button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function PaymentsPage() {
  const [tab, setTab] = useState('day');
  return (
    <section className="stack">
      <PageHead title="Payments & Dues" sub="Money actually received and paid — kept separate from billed sales and from profit." />
      <Chips label="Section" value={tab} onChange={setTab} options={[['day', 'Daily collection'], ['all', 'All payments'], ['dues', 'Customer dues']]} />
      {tab === 'day' && <DailyClosing />}
      {tab === 'all' && <AllPayments />}
      {tab === 'dues' && <DuesLedger />}
    </section>
  );
}
