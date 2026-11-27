import { useState } from 'react';
import { Chips, Empty, Field, PageHead, Seg, Stat, useAction, useConfirm, useShowMore } from '../components/ui.jsx';
import { useData } from '../state/data.jsx';
import { useSession } from '../state/session.js';
import { createExpense, EXPENSE_CATEGORIES, voidExpense } from '../db/services.js';
import { fmtDate, fmtMonthKey, fromInputDate, METHOD_SHORT, money, monthKey, PAY_METHODS, sumBy, todayKey, uid } from '../lib/utils.js';

export default function ExpensesPage() {
  const { data } = useData();
  const { user, can } = useSession();
  const confirm = useConfirm();
  const [act, busy] = useAction();
  const [submitId, setSubmitId] = useState(uid);
  const blank = { date: todayKey(), category: 'Rent', amount: '', method: 'cash', paidTo: '', note: '' };
  const [f, setF] = useState(blank);
  const [month, setMonth] = useState(() => todayKey().slice(0, 7));
  const [cat, setCat] = useState('all');
  const bind = (k) => ({ value: f[k], onChange: (e) => setF((x) => ({ ...x, [k]: e.target.value })) });

  const months = [...new Set([todayKey().slice(0, 7), ...data.expenses.map((e) => monthKey(e.date))])].sort().reverse();
  const inMonth = data.expenses.filter((e) => month === 'all' || monthKey(e.date) === month);
  const rows = inMonth.filter((e) => cat === 'all' || e.category === cat);
  const [shown, more] = useShowMore(rows, 50);
  const live = inMonth.filter((e) => !e.voided);
  const byCat = EXPENSE_CATEGORIES.map((c) => [c, sumBy(live.filter((e) => e.category === c), (e) => e.amount)]).filter(([, v]) => v > 0);

  async function save(e) {
    e.preventDefault();
    const r = await act(createExpense, [user, { ...f, date: fromInputDate(f.date), submitId }], (x) => 'Expense ' + x.expenseNo + ' saved: ' + money(x.amount) + '.');
    if (r) { setF({ ...blank, date: f.date, method: f.method }); }
    setSubmitId(uid());
  }
  async function doVoid(x) {
    const reason = await confirm({ title: 'Void expense ' + x.expenseNo + '?', body: money(x.amount) + ' ' + x.category + '. The record is kept, marked void, and removed from totals.', reason: 'Reason', confirmText: 'Void', danger: true });
    if (reason) await act(voidExpense, [user, x.id, reason], 'Expense voided.');
  }

  return (
    <section className="stack">
      <PageHead title="Expenses" sub="Shop running costs. Net profit = gross profit − these expenses." />
      {can('expenses.create') && (
        <form className="card pad stack-sm" onSubmit={save} noValidate>
          <h2 className="h sub-title">Record expense</h2>
          <div className="form-grid3">
            <Field label="Date" id="ex-date"><input id="ex-date" className="input" type="date" max={todayKey()} {...bind('date')} /></Field>
            <Field label="Category" id="ex-cat"><select id="ex-cat" className="input" {...bind('category')}>{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Amount (Rs.)" req id="ex-amt"><input id="ex-amt" className="input" type="number" min="0" step="any" inputMode="decimal" {...bind('amount')} /></Field>
            <Field label="Paid by"><Seg label="Expense method" value={f.method} onChange={(m) => setF((x) => ({ ...x, method: m }))} options={PAY_METHODS} /></Field>
            <Field label="Paid to" id="ex-to"><input id="ex-to" className="input" placeholder="e.g. landlord, NEA" {...bind('paidTo')} /></Field>
            <Field label={'Note' + (f.category === 'Other' ? ' (required)' : '')} id="ex-note"><input id="ex-note" className="input" {...bind('note')} /></Field>
          </div>
          <div><button type="submit" className="btn btn-amber" disabled={busy}>{busy ? 'Saving…' : 'Save expense'}</button></div>
        </form>
      )}
      <div className="row">
        <select className="input input-date" aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)}>
          <option value="all">All months</option>
          {months.map((m) => <option key={m} value={m}>{fmtMonthKey(m)}</option>)}
        </select>
        <Chips label="Category" value={cat} onChange={setCat} options={[['all', 'All'], ...EXPENSE_CATEGORIES.map((c) => [c, c])]} />
      </div>
      <div className="stats4">
        <Stat cls="stat-due" k={'Total ' + (month === 'all' ? 'all time' : fmtMonthKey(month))} v={money(sumBy(live, (e) => e.amount))} n={live.length + ' expenses'} />
        {byCat.slice(0, 3).map(([c, v]) => <Stat key={c} k={c} v={money(v)} />)}
      </div>
      {rows.length === 0 ? <Empty>No expenses recorded for this period.</Empty> : (
        <div className="tbl-wrap">
          <table className="rtable">
            <thead><tr><th>No.</th><th>Date</th><th>Category</th><th>Paid to / note</th><th>Method</th><th className="num">Amount</th><th>By</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>
              {shown.map((x) => (
                <tr key={x.id} className={x.voided ? 'row-muted' : ''}>
                  <td data-label="No." className="mono">{x.expenseNo}{x.voided && <span className="badge badge-muted">Void</span>}</td>
                  <td data-label="Date">{fmtDate(x.date)}</td>
                  <td data-label="Category">{x.category}</td>
                  <td data-label="Paid to">{x.paidTo} <span className="muted sm">{x.note}</span>{x.voided && <div className="due-text sm">Voided: {x.voidReason}</div>}</td>
                  <td data-label="Method">{METHOD_SHORT[x.method]}</td>
                  <td data-label="Amount" className="num"><strong>{money(x.amount)}</strong></td>
                  <td data-label="By" className="sm">{x.createdByName}</td>
                  <td className="actions">{can('expenses.void') && !x.voided && <button type="button" className="btn btn-ghost btn-sm btn-del" onClick={() => doVoid(x)}>Void</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {more}
    </section>
  );
}
