import { useMemo, useState } from 'react';
import { Chips, PageHead, Stat } from '../components/ui.jsx';
import { PrintIcon } from '../components/icons.jsx';
import { useData } from '../state/data.jsx';
import { usePrint } from '../print/printing.js';
import { buildReport } from '../lib/ledger.js';
import { addDays, fmtDayKey, fmtMonthKey, money, round2, todayKey } from '../lib/utils.js';

function presetRange(p) {
  const t = todayKey();
  const dow = new Date(t + 'T00:00:00Z').getUTCDay(); // 0 = Sunday (week starts Sunday in Nepal)
  const [y, m] = t.split('-').map(Number);
  const lastMonthEnd = addDays(t.slice(0, 8) + '01', -1);
  switch (p) {
    case 'today': return [t, t];
    case 'yesterday': return [addDays(t, -1), addDays(t, -1)];
    case 'week': return [addDays(t, -dow), t];
    case 'month': return [t.slice(0, 8) + '01', t];
    case 'lastmonth': return [lastMonthEnd.slice(0, 8) + '01', lastMonthEnd];
    case 'year': return [y + '-01-01', t];
    default: return [t.slice(0, 8) + '01', t, m];
  }
}

export default function ReportsPage() {
  const { data, ledger } = useData();
  const print = usePrint();
  const [preset, setPreset] = useState('month');
  const [custom, setCustom] = useState(() => presetRange('month'));
  const [from, to] = preset === 'custom' ? custom : presetRange(preset);
  const r = useMemo(() => buildReport(data, ledger, from, to), [data, ledger, from, to]);

  const monthly = useMemo(() => {
    if (from.slice(0, 7) === to.slice(0, 7)) return null;
    const m = new Map();
    for (const d of r.daily) {
      const k = d.key.slice(0, 7);
      const o = m.get(k) || { key: k, invoices: 0, sales: 0, returns: 0, collected: 0, expenses: 0 };
      o.invoices += d.invoices; o.sales = round2(o.sales + d.sales); o.returns = round2(o.returns + d.returns); o.collected = round2(o.collected + d.collected); o.expenses = round2(o.expenses + d.expenses);
      m.set(k, o);
    }
    return [...m.values()].sort((a, b) => (a.key < b.key ? 1 : -1));
  }, [r, from, to]);

  return (
    <section className="stack">
      <PageHead title="Reports" sub="Calculated from saved invoices, returns, payments, purchases and expenses (Nepal time).">
        <button type="button" className="btn btn-ghost" onClick={() => print({ kind: 'report', from, to })}><PrintIcon />Print report</button>
      </PageHead>
      <div className="card pad stack-sm">
        <Chips label="Period" value={preset} onChange={(p) => { setPreset(p); if (p === 'custom') setCustom([from, to]); }}
          options={[['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['month', 'This month'], ['lastmonth', 'Last month'], ['year', 'This year'], ['custom', 'Custom']]} />
        {preset === 'custom' && (
          <div className="row">
            <input className="input input-date" type="date" aria-label="From" value={custom[0]} max={custom[1]} onChange={(e) => e.target.value && setCustom([e.target.value, custom[1]])} />
            <span className="muted">to</span>
            <input className="input input-date" type="date" aria-label="To" value={custom[1]} min={custom[0]} onChange={(e) => e.target.value && setCustom([custom[0], e.target.value])} />
          </div>
        )}
        <p className="muted sm">{fmtDayKey(from)}{from !== to ? ' – ' + fmtDayKey(to) : ''}</p>
      </div>

      <h2 className="h sub-title">1 · Sales revenue (what was billed)</h2>
      <div className="stats4">
        <Stat cls="stat-all" k="Net sales revenue" v={money(r.revenue)} n={r.invoices + ' invoices • gross ' + money(r.grossSales)} />
        <Stat k="Returns" v={money(r.returnsAmount)} />
        <Stat k="Purchases (stock bought)" v={money(r.totalPurchases)} n="Not an expense — becomes cost when sold" />
        <Stat cls="stat-due" k="Credit given in period" v={money(Math.max(0, r.creditGiven))} n="Billed minus net collected" />
      </div>

      <h2 className="h sub-title">2 · Money actually received</h2>
      <div className="stats4">
        <Stat cls="stat-cash" k="Cash" v={money(r.collections.cash)} />
        <Stat cls="stat-online" k="QR" v={money(r.collections.qr)} />
        <Stat cls="stat-all" k="Bank" v={money(r.collections.bank)} />
        <Stat k="Net collected" v={money(r.collections.total - r.refunds.total)} n={'after ' + money(r.refunds.total) + ' refunds'} />
      </div>

      <h2 className="h sub-title">3 · Profit (on billed sales)</h2>
      <div className="stats4">
        <Stat k="Cost of goods sold" v={money(r.cogs)} />
        <Stat cls="stat-cash" k="Gross profit" v={money(r.grossProfit)} n={r.revenue ? Math.round((r.grossProfit / r.revenue) * 1000) / 10 + '% margin' : ''} />
        <Stat cls="stat-due" k="Expenses" v={money(r.totalExpenses)} />
        <Stat cls={r.netProfit >= 0 ? 'stat-cash' : 'stat-due'} k="Net profit" v={money(r.netProfit)} />
      </div>
      <p className="note">Profit counts a sale when it is billed, including sales still on credit. It is <strong>not</strong> cash in hand — see section 2 for money received and section 4 for what is still owed.
        {r.unknownCostLines > 0 && <> <strong className="warn-text">{r.unknownCostLines} sold line(s) have no purchase cost recorded</strong> (e.g. imported old sales), so profit is overstated for them.</>}</p>

      <h2 className="h sub-title">4 · Balances today</h2>
      <div className="stats4">
        <Stat cls="stat-due" k="Customer credit outstanding" v={money(r.customerCredit)} href="#/customers" />
        <Stat cls="stat-due" k="Supplier dues" v={money(r.supplierDues)} href="#/suppliers" />
        <Stat k="Inventory value (cost)" v={money(r.inventoryCost)} n={'Retail value ' + money(r.inventoryRetail)} />
        <Stat k="Refunds owed to customers" v={money(r.customerRefundDue)} />
      </div>

      {monthly && (
        <>
          <h2 className="h sub-title">Month by month</h2>
          <div className="tbl-wrap">
            <table className="rtable">
              <thead><tr><th>Month</th><th className="num">Invoices</th><th className="num">Sales</th><th className="num">Returns</th><th className="num">Collected</th><th className="num">Expenses</th></tr></thead>
              <tbody>{monthly.map((m) => <tr key={m.key}><td data-label="Month">{fmtMonthKey(m.key)}</td><td data-label="Invoices" className="num">{m.invoices}</td><td data-label="Sales" className="num">{money(m.sales)}</td><td data-label="Returns" className="num">{money(m.returns)}</td><td data-label="Collected" className="num">{money(m.collected)}</td><td data-label="Expenses" className="num">{money(m.expenses)}</td></tr>)}</tbody>
            </table>
          </div>
        </>
      )}

      <h2 className="h sub-title">Day by day</h2>
      {r.daily.length === 0 ? <p className="muted">No activity in this period.</p> : (
        <div className="tbl-wrap">
          <table className="rtable">
            <thead><tr><th>Date</th><th className="num">Invoices</th><th className="num">Sales</th><th className="num">Returns</th><th className="num">Cash</th><th className="num">QR</th><th className="num">Bank</th><th className="num">Expenses</th></tr></thead>
            <tbody>{r.daily.map((d) => <tr key={d.key}><td data-label="Date">{fmtDayKey(d.key)}</td><td data-label="Invoices" className="num">{d.invoices}</td><td data-label="Sales" className="num">{money(d.sales)}</td><td data-label="Returns" className="num">{money(d.returns)}</td><td data-label="Cash" className="num">{money(d.cash)}</td><td data-label="QR" className="num">{money(d.qr)}</td><td data-label="Bank" className="num">{money(d.bank)}</td><td data-label="Expenses" className="num">{money(d.expenses)}</td></tr>)}</tbody>
          </table>
        </div>
      )}

      <div className="two-col">
        <div className="card pad stack-sm">
          <h2 className="h sub-title">Top products</h2>
          {r.topProducts.length === 0 ? <p className="muted">No sales.</p> : (
            <table className="rtable rtable-fixed"><thead><tr><th>Product</th><th className="num">Qty</th><th className="num">Revenue</th></tr></thead>
              <tbody>{r.topProducts.map((p) => <tr key={p.key}><td data-label="Product">{p.name}</td><td data-label="Qty" className="num">{p.qty}</td><td data-label="Revenue" className="num">{money(p.revenue)}</td></tr>)}</tbody></table>
          )}
        </div>
        <div className="card pad stack-sm">
          <h2 className="h sub-title">Expenses by category</h2>
          {Object.keys(r.expenseByCat).length === 0 ? <p className="muted">No expenses.</p> : (
            <table className="rtable rtable-fixed"><thead><tr><th>Category</th><th className="num">Amount</th></tr></thead>
              <tbody>{Object.entries(r.expenseByCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => <tr key={c}><td data-label="Category">{c}</td><td data-label="Amount" className="num">{money(v)}</td></tr>)}</tbody></table>
          )}
        </div>
      </div>
    </section>
  );
}
