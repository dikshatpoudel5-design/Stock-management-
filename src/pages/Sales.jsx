import { useMemo, useState } from 'react';
import { Chips, Empty, Field, Modal, PageHead, SearchBox, Seg, Stat, StatusBadge, useAction, useConfirm, useShowMore } from '../components/ui.jsx';
import { CustomerPicker, PaymentRows, ProductPicker, emptyPayment } from '../components/pickers.jsx';
import { EditIcon, PlusIcon, PrintIcon, ReturnIcon, XIcon } from '../components/icons.jsx';
import { useData } from '../state/data.jsx';
import { useSession } from '../state/session.js';
import { usePrint } from '../print/printing.js';
import { navigate, useRoute } from '../state/router.js';
import { addDocPayment, cancelSale, createPurchaseReturn, createSale, createSaleReturn, editSale, voidPayment } from '../db/services.js';
import { billTotals, effectiveUnitPrice } from '../lib/ledger.js';
import {
  dayKey, fmtDateTime, fromInputDateTime, matches, METHOD_SHORT, money, nowIso, PAY_METHODS, plural, productLabel, round2, sumBy,
  toInputDateTime, todayKey, tokensOf, uid
} from '../lib/utils.js';

/* ---------------- list ---------------- */
export function DateRange({ from, to, onChange }) {
  const t = todayKey();
  const month = t.slice(0, 8) + '01';
  return (
    <div className="row">
      <input className="input input-date" type="date" aria-label="From date" value={from} max={to || undefined} onChange={(e) => onChange(e.target.value, to)} />
      <span className="muted">to</span>
      <input className="input input-date" type="date" aria-label="To date" value={to} min={from || undefined} onChange={(e) => onChange(from, e.target.value)} />
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(t, t)}>Today</button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(month, t)}>This month</button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange('', '')}>All</button>
    </div>
  );
}

export function SalesPage() {
  const { data, ledger } = useData();
  const { can } = useSession();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const toks = tokensOf(q);
  const inRange = (s) => (!from || dayKey(s.date) >= from) && (!to || dayKey(s.date) <= to);
  const base = data.sales.filter((s) => inRange(s) && matches(s.invoiceNo + ' ' + s.customerName + ' ' + s.customerPhone + ' ' + s.items.map((i) => i.name + ' ' + i.sku).join(' '), toks));
  const views = base.map((s) => ledger.saleViews.get(s.id));
  const by = (st) => views.filter((v) => v.status === st).length;
  const rows = status === 'all' ? views : views.filter((v) => v.status === status);
  const [shown, more] = useShowMore(rows, 50);
  const active = views.filter((v) => !v.cancelled);

  return (
    <section className="stack">
      <PageHead title="Invoices" sub="All sales with payment status calculated from recorded payments and returns.">
        {can('sales.create') && <a className="btn btn-amber" href="#/sales/new"><PlusIcon />New sale</a>}
      </PageHead>
      <div className="stats">
        <Stat cls="stat-all" k="Billed (net of returns)" v={money(sumBy(active, (v) => v.net))} n={plural(active.length, 'invoice')} />
        <Stat cls="stat-cash" k="Received on these invoices" v={money(sumBy(active, (v) => v.paid))} />
        <Stat cls="stat-due" k="Still due" v={money(sumBy(active, (v) => v.balance))} n={plural(active.filter((v) => v.balance > 0).length, 'invoice')} />
      </div>
      <div className="card pad stack-sm">
        <SearchBox id="sale-search" value={q} onChange={setQ} placeholder="Search invoice no., customer, phone or tyre" label="Search invoices" />
        <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
        <Chips label="Payment status" value={status} onChange={setStatus}
          options={[['all', 'All', views.length], ['paid', 'Paid', by('paid')], ['partial', 'Partially paid', by('partial')], ['unpaid', 'Unpaid', by('unpaid')], ['refund_due', 'Refund due', by('refund_due')], ['cancelled', 'Cancelled', by('cancelled')]]} />
      </div>
      {rows.length === 0 ? <Empty>{data.sales.length ? 'No invoices match.' : 'No sales recorded yet.'}</Empty> : (
        <div className="tbl-wrap">
          <table className="rtable">
            <thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Items</th><th className="num">Total</th><th className="num">Paid</th><th className="num">Balance</th><th>Status</th></tr></thead>
            <tbody>
              {shown.map((v) => (
                <tr key={v.id} className={v.cancelled ? 'row-muted' : ''}>
                  <td data-label="Invoice"><a className="strong-link" href={'#/sales/' + v.id}>{v.doc.invoiceNo}</a></td>
                  <td data-label="Date" className="sm">{fmtDateTime(v.doc.date)}</td>
                  <td data-label="Customer">{v.doc.customerId ? <a href={'#/customers/' + v.doc.customerId}>{v.doc.customerName}</a> : v.doc.customerName}<div className="muted sm">{v.doc.customerPhone}</div></td>
                  <td data-label="Items" className="sm">{v.doc.items.map((i) => i.name + ' × ' + i.qty).join(', ')}</td>
                  <td data-label="Total" className="num"><strong>{money(v.doc.total)}</strong>{v.returned > 0 && <div className="muted sm">−{money(v.returned)} returned</div>}</td>
                  <td data-label="Paid" className="num">{money(v.paid)}</td>
                  <td data-label="Balance" className={'num ' + (v.balance > 0 ? 'due-text' : '')}>{v.refundDue > 0 ? <span className="warn-text">Refund {money(v.refundDue)}</span> : money(v.balance)}</td>
                  <td data-label="Status"><StatusBadge status={v.status} /></td>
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

/* ---------------- new / edit ---------------- */
export function SaleEditor({ editId }) {
  const { data, ledger } = useData();
  const { user, can } = useSession();
  const [act, busy] = useAction();
  const existing = editId ? data.sales.find((s) => s.id === editId) : null;
  const view = existing ? ledger.saleViews.get(existing.id) : null;
  const [submitId, setSubmitId] = useState(uid);
  const [lines, setLines] = useState(() => existing ? existing.items.map((i) => ({ key: uid(), productId: i.productId, qty: String(i.qty), unitPrice: String(i.unitPrice) })) : []);
  const [discType, setDiscType] = useState(existing?.discountType || 'pct');
  const [discValue, setDiscValue] = useState(existing?.discountValue ? String(existing.discountValue) : '');
  const [customer, setCustomer] = useState(existing?.customerId ? { id: existing.customerId } : null);
  const [payRows, setPayRows] = useState(null); // null = automatic "full cash"
  const [date, setDate] = useState(() => toInputDateTime(existing?.date || nowIso()));
  const [notes, setNotes] = useState(existing?.notes || '');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const viewCost = can('products.viewCost');

  const prodById = useMemo(() => new Map(data.products.map((p) => [p.id, p])), [data.products]);
  const items = lines.map((l) => ({ qty: parseInt(l.qty, 10) || 0, unitPrice: parseFloat(l.unitPrice) || 0 }));
  const { subtotal, discount, total } = billTotals(items, discType, discValue);
  const rows = payRows ?? (total > 0 ? [{ ...emptyPayment('cash', String(total)), key: 'auto' }] : []);

  if (editId && !existing) return <Empty title="Invoice not found"><a href="#/sales">Back to invoices</a></Empty>;
  if (existing && (existing.status === 'cancelled' || existing.legacy || view.returns.length)) {
    return <Empty title="This invoice cannot be edited">{existing.status === 'cancelled' ? 'It is cancelled.' : existing.legacy ? 'It was imported from the previous version and its lines are not linked to stock.' : 'It has returns recorded.'} <a href={'#/sales/' + existing.id}>Back to invoice</a></Empty>;
  }

  function addProduct(p) {
    setErr('');
    setLines((ls) => {
      const i = ls.findIndex((l) => l.productId === p.id);
      if (i >= 0) return ls.map((l, idx) => (idx === i ? { ...l, qty: String((parseInt(l.qty, 10) || 0) + 1) } : l));
      return [...ls, { key: uid(), productId: p.id, qty: '1', unitPrice: p.sellingPrice ? String(p.sellingPrice) : '' }];
    });
  }
  const setLine = (key, patch) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  async function save() {
    setErr('');
    if (!lines.length) return setErr('Add at least one product.');
    const custInput = customer?.id ? { id: customer.id } : customer?.name?.trim() ? customer : null;
    let r;
    if (existing) {
      r = await act(editSale, [user, existing.id, { items: lines.map((l) => ({ productId: l.productId, qty: l.qty, unitPrice: l.unitPrice })), discountType: discType, discountValue: discValue, customer: custInput, notes, reason }], (s) => s.invoiceNo + ' updated.');
    } else {
      const at = fromInputDateTime(date);
      if (!at) return setErr('Set a valid sale date and time.');
      r = await act(createSale, [user, {
        submitId, date: at, items: lines.map((l) => ({ productId: l.productId, qty: l.qty, unitPrice: l.unitPrice })),
        discountType: discType, discountValue: discValue, customer: custInput, notes,
        payments: rows.map((p) => ({ method: p.method, amount: p.amount, reference: p.reference }))
      }], (s) => 'Saved ' + s.invoiceNo + ' — ' + money(s.total) + '. Stock updated.');
      if (!r) setSubmitId(uid()); // allow a corrected retry
    }
    if (r) navigate('/sales/' + r.id + (existing ? '' : '?new=1'));
  }

  const credit = round2(total - (existing ? view.paid : rows.reduce((a, p) => a + (parseFloat(p.amount) || 0), 0)));

  return (
    <section className="stack">
      {existing && <a href={'#/sales/' + existing.id} className="back">← {existing.invoiceNo}</a>}
      <PageHead title={existing ? 'Edit ' + existing.invoiceNo : 'New Sale'} sub={existing ? 'Stock is adjusted by the difference. The previous version is kept in the invoice history.' : 'Pick products from stock — stock decreases automatically when the sale is saved.'} />
      <div className="sell-layout">
        <div className="card pad stack sell-form">
          <ProductPicker products={data.products} onPick={addProduct} autoFocus={!existing} id="sale-pick" priceOf={(p) => p.sellingPrice} />
          {lines.length === 0 ? <p className="note">Search above and press Enter (or click) to add a product. Add the same product again to increase its quantity.</p> : (
            <div className="lines">
              {lines.map((l, idx) => {
                const p = prodById.get(l.productId);
                const q = parseInt(l.qty, 10) || 0;
                const price = parseFloat(l.unitPrice) || 0;
                const avail = (p?.qty || 0) + (existing ? existing.items.filter((i) => i.productId === l.productId).reduce((a, i) => a + i.qty, 0) : 0);
                return (
                  <div key={l.key} className="line2">
                    <div className="line2-name">
                      <span className="muted">{idx + 1}.</span> <strong>{p ? productLabel(p) : 'Unknown product'}</strong>
                      <div className="muted sm">{p?.sku} • {avail} available{p?.rack ? ' • Rack ' + p.rack : ''}</div>
                      {q > avail && <div className="err-text sm">Only {avail} in stock.</div>}
                      {viewCost && p?.costPrice > 0 && price > 0 && price < p.costPrice && <div className="warn-text sm">Below purchase price ({money(p.costPrice)}).</div>}
                      {!price && <div className="warn-text sm">Enter the price.</div>}
                    </div>
                    <input className="input" type="number" min="1" step="1" inputMode="numeric" aria-label="Quantity" value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} />
                    <input className="input" type="number" min="0" step="any" inputMode="decimal" aria-label="Unit price" value={l.unitPrice} onChange={(e) => setLine(l.key, { unitPrice: e.target.value })} />
                    <span className="num"><strong>{money(q * price)}</strong></span>
                    <button type="button" className="icon-btn" aria-label={'Remove ' + (p ? productLabel(p) : 'line')} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><XIcon /></button>
                  </div>
                );
              })}
            </div>
          )}
          <div className="form-grid">
            <Field label="Discount" id="disc-v">
              <div className="row nowrap">
                <Seg label="Discount type" value={discType} onChange={setDiscType} options={[['pct', '%'], ['amt', 'Rs.']]} />
                <input id="disc-v" className="input" type="number" min="0" step="any" inputMode="decimal" placeholder="0" value={discValue} onChange={(e) => setDiscValue(e.target.value)} />
              </div>
            </Field>
            {!existing && (
              <Field label="Sale date & time (Nepal)" id="sale-date">
                <input id="sale-date" className="input" type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
            )}
          </div>
          <div className="calc" aria-live="polite">
            <div className="calc-row"><span>Subtotal ({items.reduce((a, i) => a + i.qty, 0)} items)</span><span>{money(subtotal)}</span></div>
            <div className="calc-row"><span>Discount{discType === 'pct' && Number(discValue) ? ' (' + discValue + '%)' : ''}</span><span>− {money(discount)}</span></div>
            <div className="calc-total"><span>Total</span><span className="calc-big h">{money(total)}</span></div>
          </div>
        </div>

        <div className="card pad stack sell-side">
          <h2 className="h sub-title">Customer</h2>
          <CustomerPicker customers={data.customers} totals={ledger.customerTotals} value={customer} onChange={setCustomer} required={credit > 0} />
          {credit > 0 && !customer?.id && <p className="note">Unpaid amount (credit) needs the customer’s name and phone.</p>}
          {existing ? (
            <div className="stack-sm">
              <p className="readout">Already paid on this invoice: <strong>{money(view.paid)}</strong>. {credit > 0 ? 'Remaining after edit: ' + money(credit) : credit < 0 ? 'Customer will be owed a refund of ' + money(-credit) : 'Fully paid.'}</p>
              <Field label="Reason for edit" req id="edit-reason"><input id="edit-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. wrong quantity entered" /></Field>
            </div>
          ) : (
            <>
              <h2 className="h sub-title">Payment</h2>
              <PaymentRows total={total} rows={rows} onChange={setPayRows} />
            </>
          )}
          <Field label="Notes (optional)" id="sale-notes"><input id="sale-notes" className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          {err && <p className="err-msg" role="alert">{err}</p>}
          <button type="button" className="btn btn-amber btn-wide btn-lg" disabled={busy || !lines.length} onClick={save}>{busy ? 'Saving…' : existing ? 'Save changes' : 'Save sale'}</button>
        </div>
      </div>
    </section>
  );
}

/* ---------------- payments & returns (shared with purchases) ---------------- */
export function PaymentModal({ kind, doc, view, refund, onClose }) {
  const { user } = useSession();
  const confirm = useConfirm();
  const [act, busy] = useAction();
  const [submitId, setSubmitId] = useState(uid);
  const max = refund ? view.refundDue : view.balance;
  const [method, setMethod] = useState('cash');
  const [amount, setAmount] = useState(String(max));
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [at, setAt] = useState(() => toInputDateTime(nowIso()));
  const no = kind === 'sale' ? doc.invoiceNo : doc.purchaseNo;
  const title = refund ? (kind === 'sale' ? 'Refund customer' : 'Refund from supplier') : (kind === 'sale' ? 'Record payment received' : 'Pay supplier');

  async function save(e, confirmDuplicate = false) {
    e?.preventDefault();
    const input = { refType: kind, refId: doc.id, refund: !!refund, method, amount, reference, note, at: fromInputDateTime(at), submitId: confirmDuplicate ? uid() : submitId, confirmDuplicate };
    try {
      const r = await act(addDocPayment, [user, input], (p) => (refund ? 'Refund ' : 'Payment ') + p.receiptNo + ' saved: ' + money(p.amount) + '.');
      if (r) onClose(); else setSubmitId(uid());
    } catch (err) {
      if (err?.code === 'maybe_duplicate' && await confirm({ title: 'Possible duplicate payment', body: err.message, confirmText: 'Yes, save second payment', danger: true })) await save(null, true);
    }
  }
  return (
    <Modal title={title + ' — ' + no} onClose={onClose}
      footer={<><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="submit" form="pay-form" className="btn btn-green" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <form id="pay-form" className="stack-sm" onSubmit={save} noValidate>
        <p className="readout">{refund ? 'Refund due' : 'Balance due'}: <strong>{money(max)}</strong></p>
        <Field label="Method"><Seg label="Payment method" value={method} onChange={setMethod} options={PAY_METHODS} /></Field>
        <div className="form-grid">
          <Field label="Amount (Rs.)" id="pm-amt"><input id="pm-amt" className="input" type="number" min="0" step="any" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Date & time" id="pm-at"><input id="pm-at" className="input" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></Field>
        </div>
        <Field label={method === 'cash' ? 'Reference (optional)' : 'Transaction / cheque reference'} id="pm-ref" hint="References must be unique — this blocks entering the same payment twice."><input id="pm-ref" className="input" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        <Field label="Note" id="pm-note"><input id="pm-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </form>
    </Modal>
  );
}

export function ReturnModal({ kind, doc, view, onClose }) {
  const { user, can } = useSession();
  const [act, busy] = useAction();
  const [submitId, setSubmitId] = useState(uid);
  const [qty, setQty] = useState({});
  const [restock, setRestock] = useState(true);
  const [reason, setReason] = useState('');
  const [refundMethod, setRefundMethod] = useState('cash');
  const [refund, setRefund] = useState('');
  const [reference, setReference] = useState('');
  const amount = round2(doc.items.reduce((a, it, idx) => a + (parseInt(qty[idx], 10) || 0) * effectiveUnitPrice(doc, it), 0));
  const overpaidAfter = round2(view.paid - (view.net - amount));
  const canRefund = kind === 'sale' ? true : can('purchases.pay');

  async function save(e) {
    e.preventDefault();
    const lines = Object.entries(qty).map(([line, q]) => ({ line: Number(line), qty: q })).filter((l) => Number(l.qty));
    const input = { submitId, lines, reason, restock, refund: Number(refund) ? { method: refundMethod, amount: refund, reference } : null };
    const r = kind === 'sale'
      ? await act(createSaleReturn, [user, { ...input, saleId: doc.id }], (x) => 'Return ' + x.returnNo + ' saved: ' + money(x.amount) + '.')
      : await act(createPurchaseReturn, [user, { ...input, purchaseId: doc.id }], (x) => 'Return ' + x.returnNo + ' saved: ' + money(x.amount) + '.');
    if (r) onClose(); else setSubmitId(uid());
  }

  return (
    <Modal wide title={(kind === 'sale' ? 'Customer return — ' + doc.invoiceNo : 'Return to supplier — ' + doc.purchaseNo)} onClose={onClose}
      footer={<><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="submit" form="ret-form" className="btn btn-amber" disabled={busy || !amount}>Save return</button></>}>
      <form id="ret-form" className="stack-sm" onSubmit={save} noValidate>
        <div className="tbl-wrap">
          <table className="rtable">
            <thead><tr><th>Item</th><th className="num">{kind === 'sale' ? 'Sold' : 'Bought'}</th><th className="num">Already returned</th><th className="num">Net price</th><th>Return qty</th></tr></thead>
            <tbody>
              {doc.items.map((it, idx) => {
                const left = it.qty - (view.returnedQty[idx] || 0);
                return (
                  <tr key={idx}>
                    <td data-label="Item">{it.name}</td>
                    <td data-label="Qty" className="num">{it.qty}</td>
                    <td data-label="Returned" className="num">{view.returnedQty[idx] || 0}</td>
                    <td data-label="Net price" className="num">{money(effectiveUnitPrice(doc, it))}</td>
                    <td data-label="Return qty"><input className="input input-qty" type="number" min="0" max={left} step="1" inputMode="numeric" aria-label={'Return quantity for ' + it.name} disabled={left <= 0}
                      value={qty[idx] ?? ''} placeholder={left > 0 ? '0–' + left : 'none left'} onChange={(e) => setQty((q) => ({ ...q, [idx]: e.target.value }))} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {kind === 'sale' && (
          <label className="check"><input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} /> Put returned items back into stock (untick for damaged items)</label>
        )}
        <Field label="Reason" req id="ret-reason"><input id="ret-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. wrong size, manufacturing defect" /></Field>
        <p className="readout">Return value: <strong>{money(amount)}</strong>. {kind === 'sale' ? 'The customer’s bill is reduced by this amount.' : 'The amount owed to the supplier is reduced.'}
          {overpaidAfter > 0 && <> Already paid beyond the new total: <strong>{money(overpaidAfter)}</strong>.</>}</p>
        {overpaidAfter > 0 && canRefund && (
          <div className="form-grid3">
            <Field label={kind === 'sale' ? 'Refund now (optional)' : 'Refund received now (optional)'} id="ret-ref-amt">
              <input id="ret-ref-amt" className="input" type="number" min="0" max={overpaidAfter} step="any" inputMode="decimal" value={refund} placeholder={String(overpaidAfter)} onChange={(e) => setRefund(e.target.value)} />
            </Field>
            <Field label="Method"><Seg label="Refund method" value={refundMethod} onChange={setRefundMethod} options={PAY_METHODS} /></Field>
            <Field label="Reference" id="ret-ref"><input id="ret-ref" className="input" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
          </div>
        )}
      </form>
    </Modal>
  );
}

export function PaymentsTable({ payments, canVoid, kind }) {
  const { user } = useSession();
  const confirm = useConfirm();
  const [act] = useAction();
  const print = usePrint();
  if (!payments.length) return <p className="muted">No payments recorded.</p>;
  async function doVoid(p) {
    const reason = await confirm({
      title: 'Void payment ' + p.receiptNo + '?', danger: true, confirmText: 'Void payment', reason: 'Reason for voiding',
      body: money(p.amount) + ' ' + METHOD_SHORT[p.method] + ' on ' + fmtDateTime(p.at) + '. The record is kept (marked void) and the balance is recalculated.'
    });
    if (reason) await act(voidPayment, [user, p.id, reason], 'Payment voided.');
  }
  return (
    <div className="tbl-wrap">
      <table className="rtable">
        <thead><tr><th>Receipt</th><th>Date</th><th>Type</th><th>Method</th><th>Reference</th><th className="num">Amount</th><th>By</th><th><span className="sr">Actions</span></th></tr></thead>
        <tbody>
          {payments.map((p) => {
            const isRefund = kind === 'sale' ? p.direction === 'out' : p.direction === 'in';
            return (
              <tr key={p.id} className={p.voided ? 'row-muted' : ''}>
                <td data-label="Receipt" className="mono">{p.receiptNo}</td>
                <td data-label="Date" className="sm">{fmtDateTime(p.at)}</td>
                <td data-label="Type">{isRefund ? 'Refund' : 'Payment'}{p.voided && <span className="badge badge-muted">Void</span>}</td>
                <td data-label="Method">{METHOD_SHORT[p.method]}</td>
                <td data-label="Reference" className="sm">{p.reference || '—'}{p.note && <div className="muted">{p.note}</div>}{p.voided && <div className="due-text">Voided: {p.voidReason}</div>}</td>
                <td data-label="Amount" className="num"><strong>{isRefund ? '−' : ''}{money(p.amount)}</strong></td>
                <td data-label="By" className="sm">{p.createdByName}</td>
                <td className="actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => print({ kind: 'receipt', receiptNo: p.receiptNo })}>Receipt</button>
                  {canVoid && !p.voided && <button type="button" className="btn btn-ghost btn-sm btn-del" onClick={() => doVoid(p)}>Void</button>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function DocTotals({ v, kind }) {
  const d = v.doc;
  return (
    <div className="calc">
      <div className="calc-row"><span>Subtotal</span><span>{money(d.subtotal)}</span></div>
      {d.discount > 0 && <div className="calc-row"><span>Discount{d.discountType === 'pct' ? ' (' + d.discountValue + '%)' : ''}</span><span>− {money(d.discount)}</span></div>}
      <div className="calc-row"><span>Total</span><span>{money(d.total)}</span></div>
      {v.returned > 0 && <div className="calc-row"><span>Returned</span><span>− {money(v.returned)}</span></div>}
      {v.cancelled && <div className="calc-row"><span>Cancelled — nothing owed</span><span /></div>}
      <div className="calc-row"><span>{kind === 'sale' ? 'Received' : 'Paid to supplier'}</span><span>{money(v.paid)}</span></div>
      <div className="calc-total">
        <span>{v.refundDue > 0 ? 'Refund due' : 'Balance due'}</span>
        <span className="calc-big h">{money(v.refundDue > 0 ? v.refundDue : v.balance)}</span>
      </div>
    </div>
  );
}

export function History({ entityId, revisions, extra }) {
  const { data } = useData();
  const log = data.auditLog.filter((a) => a.entityId === entityId);
  return (
    <details className="card pad">
      <summary className="h sub-title">History ({log.length})</summary>
      <ul className="timeline">
        {extra}
        {log.map((a) => <li key={a.id}><span className="muted sm">{fmtDateTime(a.at)} • {a.userName}</span><div>{a.summary}</div></li>)}
      </ul>
      {revisions?.length > 0 && (
        <div className="stack-sm">
          <h3 className="label">Earlier versions</h3>
          {revisions.map((r, i) => (
            <div key={i} className="note">
              <strong>{fmtDateTime(r.at)}</strong> by {r.userName} — {r.reason}<br />
              Before: {r.before.items.map((it) => it.name + ' × ' + it.qty + ' @ ' + money(it.unitPrice)).join(', ')}; total {money(r.before.total)}
            </div>
          ))}
        </div>
      )}
    </details>
  );
}

/* ---------------- detail ---------------- */
export function SaleDetail({ id }) {
  const { data, ledger } = useData();
  const { user, can } = useSession();
  const route = useRoute();
  const print = usePrint();
  const confirm = useConfirm();
  const [act] = useAction();
  const [modal, setModal] = useState(null);
  const v = ledger.saleViews.get(id);
  if (!v) return <Empty title="Invoice not found"><a href="#/sales">Back to invoices</a></Empty>;
  const s = v.doc;
  const editable = can('sales.edit') && !v.cancelled && !s.legacy && !v.returns.length;

  async function doCancel() {
    const reason = await confirm({
      title: 'Cancel ' + s.invoiceNo + '?', danger: true, confirmText: 'Cancel invoice', reason: 'Reason for cancelling', typeToConfirm: 'CANCEL',
      body: (
        <div className="stack-sm">
          <p>The invoice stays on record marked <strong>Cancelled</strong>. Items not already returned go back into stock.</p>
          {v.paid > 0 && <p className="warn-msg">{money(v.paid)} has been paid on this invoice. After cancelling, record the refund to the customer.</p>}
        </div>
      )
    });
    if (reason) await act(cancelSale, [user, s.id, reason], s.invoiceNo + ' cancelled. Stock restored.');
  }

  return (
    <section className="stack">
      <a href="#/sales" className="back">← Invoices</a>
      {route.query.new && <div className="ok-msg row between"><span>Sale saved. Stock has been reduced.</span><span className="row"><button type="button" className="btn btn-ghost btn-sm" onClick={() => print({ kind: 'invoice', id, format: 'a4' })}>Print A4</button><button type="button" className="btn btn-ghost btn-sm" onClick={() => print({ kind: 'invoice', id, format: 'thermal' })}>Print receipt</button><a className="btn btn-amber btn-sm" href="#/sales/new">Next sale</a></span></div>}
      <PageHead title={s.invoiceNo} sub={fmtDateTime(s.date) + ' • by ' + (s.createdByName || '—')}>
        <StatusBadge status={v.status} />
        <button type="button" className="btn btn-ghost" onClick={() => print({ kind: 'invoice', id, format: 'a4' })}><PrintIcon />A4</button>
        <button type="button" className="btn btn-ghost" onClick={() => print({ kind: 'invoice', id, format: 'thermal' })}><PrintIcon />Receipt</button>
      </PageHead>
      {v.cancelled && <p className="err-msg">Cancelled on {fmtDateTime(s.cancelledAt)} — {s.cancelReason}</p>}
      {s.legacy && <p className="note">Imported from the previous version. These lines are not linked to stock and have no recorded purchase cost.</p>}
      <div className="row">
        {can('payments.receive') && v.balance > 0 && <button type="button" className="btn btn-green" onClick={() => setModal('pay')}>Record payment</button>}
        {can('payments.refund') && v.refundDue > 0 && <button type="button" className="btn btn-ghost" onClick={() => setModal('refund')}>Record refund ({money(v.refundDue)})</button>}
        {can('sales.return') && !v.cancelled && <button type="button" className="btn btn-ghost" onClick={() => setModal('return')}><ReturnIcon />Return items</button>}
        {editable && <a className="btn btn-ghost" href={'#/sales/' + id + '/edit'}><EditIcon />Edit</a>}
        {can('sales.cancel') && !v.cancelled && <button type="button" className="btn btn-ghost btn-del" onClick={doCancel}>Cancel invoice</button>}
      </div>
      <div className="detail-grid">
        <div className="card pad stack-sm">
          <div className="k">Customer</div>
          <div>{s.customerId ? <a className="strong-link" href={'#/customers/' + s.customerId}>{s.customerName}</a> : <strong>{s.customerName}</strong>} <span className="muted">{s.customerPhone}</span></div>
          <div className="tbl-wrap">
            <table className="rtable">
              <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Amount</th><th className="num">Returned</th></tr></thead>
              <tbody>
                {s.items.map((it, idx) => (
                  <tr key={idx}>
                    <td data-label="Item">{it.productId ? <a href={'#/products/' + it.productId}>{it.name}</a> : it.name} <span className="muted sm">{it.sku}</span></td>
                    <td data-label="Qty" className="num">{it.qty}</td>
                    <td data-label="Rate" className="num">{money(it.unitPrice)}</td>
                    <td data-label="Amount" className="num">{money(it.qty * it.unitPrice)}</td>
                    <td data-label="Returned" className="num">{v.returnedQty[idx] || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {s.notes && <p className="muted sm">Note: {s.notes}</p>}
        </div>
        <DocTotals v={v} kind="sale" />
      </div>
      <h2 className="h sub-title">Payments</h2>
      <PaymentsTable payments={v.payments.concat(data.payments.filter((p) => p.refId === id && p.voided))} canVoid={can('payments.void')} kind="sale" />
      {v.returns.length > 0 && (
        <>
          <h2 className="h sub-title">Returns</h2>
          {v.returns.map((r) => (
            <div key={r.id} className="card pad sm">
              <strong>{r.returnNo}</strong> • {fmtDateTime(r.date)} • {r.items.map((i) => i.name + ' × ' + i.qty).join(', ')} • <strong>{money(r.amount)}</strong> • {r.restock ? 'Restocked' : 'Not restocked'} • {r.reason} <span className="muted">({r.createdByName})</span>
            </div>
          ))}
        </>
      )}
      <History entityId={id} revisions={s.revisions} />
      {(modal === 'pay' || modal === 'refund') && <PaymentModal kind="sale" doc={s} view={v} refund={modal === 'refund'} onClose={() => setModal(null)} />}
      {modal === 'return' && <ReturnModal kind="sale" doc={s} view={v} onClose={() => setModal(null)} />}
    </section>
  );
}

