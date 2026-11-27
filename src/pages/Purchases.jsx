import { useMemo, useState } from 'react';
import { Chips, Empty, Field, PageHead, SearchBox, Seg, Stat, StatusBadge, useAction, useConfirm, useShowMore } from '../components/ui.jsx';
import { PaymentRows, ProductPicker } from '../components/pickers.jsx';
import { PlusIcon, PrintIcon, ReturnIcon, XIcon } from '../components/icons.jsx';
import { useData } from '../state/data.jsx';
import { useSession } from '../state/session.js';
import { usePrint } from '../print/printing.js';
import { navigate, useRoute } from '../state/router.js';
import { cancelPurchase, createPurchase } from '../db/services.js';
import { billTotals } from '../lib/ledger.js';
import { dayKey, fmtDate, fmtDateTime, fromInputDate, matches, money, productLabel, sumBy, todayKey, tokensOf, uid } from '../lib/utils.js';
import { DateRange, DocTotals, History, PaymentModal, PaymentsTable, ReturnModal } from './Sales.jsx';
import { ProductForm } from './Products.jsx';
import { SupplierForm } from './Parties.jsx';

export function PurchasesPage() {
  const { data, ledger } = useData();
  const { can } = useSession();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const toks = tokensOf(q);
  const views = data.purchases
    .filter((p) => (!from || dayKey(p.date) >= from) && (!to || dayKey(p.date) <= to))
    .filter((p) => matches(p.purchaseNo + ' ' + p.supplierName + ' ' + p.supplierInvoiceNo + ' ' + p.items.map((i) => i.name).join(' '), toks))
    .map((p) => ledger.purchaseViews.get(p.id));
  const rows = status === 'all' ? views : views.filter((v) => v.status === status);
  const [shown, more] = useShowMore(rows, 50);
  const active = views.filter((v) => !v.cancelled);
  const by = (s) => views.filter((v) => v.status === s).length;

  return (
    <section className="stack">
      <PageHead title="Purchases" sub="Stock bought from suppliers. Saving a purchase increases stock and updates the average purchase price.">
        {can('purchases.create') && <a className="btn btn-amber" href="#/purchases/new"><PlusIcon />New purchase</a>}
      </PageHead>
      <div className="stats">
        <Stat cls="stat-all" k="Purchased (net)" v={money(sumBy(active, (v) => v.net))} n={active.length + ' purchases'} />
        <Stat cls="stat-cash" k="Paid to suppliers" v={money(sumBy(active, (v) => v.paid))} />
        <Stat cls="stat-due" k="Still owed to suppliers" v={money(sumBy(active, (v) => v.balance))} />
      </div>
      <div className="card pad stack-sm">
        <SearchBox id="pur-search" value={q} onChange={setQ} placeholder="Search purchase no., supplier, supplier bill no. or product" label="Search purchases" />
        <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
        <Chips label="Status" value={status} onChange={setStatus}
          options={[['all', 'All', views.length], ['paid', 'Paid', by('paid')], ['partial', 'Partially paid', by('partial')], ['unpaid', 'Unpaid', by('unpaid')], ['cancelled', 'Cancelled', by('cancelled')]]} />
      </div>
      {rows.length === 0 ? <Empty>{data.purchases.length ? 'No purchases match.' : 'No purchases recorded yet.'}</Empty> : (
        <div className="tbl-wrap">
          <table className="rtable">
            <thead><tr><th>Purchase</th><th>Date</th><th>Supplier</th><th>Supplier bill</th><th className="num">Total</th><th className="num">Paid</th><th className="num">Balance</th><th>Status</th></tr></thead>
            <tbody>
              {shown.map((v) => (
                <tr key={v.id} className={v.cancelled ? 'row-muted' : ''}>
                  <td data-label="Purchase"><a className="strong-link" href={'#/purchases/' + v.id}>{v.doc.purchaseNo}</a></td>
                  <td data-label="Date">{fmtDate(v.doc.date)}</td>
                  <td data-label="Supplier"><a href={'#/suppliers/' + v.doc.supplierId}>{v.doc.supplierName}</a></td>
                  <td data-label="Supplier bill">{v.doc.supplierInvoiceNo || '—'}</td>
                  <td data-label="Total" className="num"><strong>{money(v.doc.total)}</strong></td>
                  <td data-label="Paid" className="num">{money(v.paid)}</td>
                  <td data-label="Balance" className={'num ' + (v.balance > 0 ? 'due-text' : '')}>{money(v.balance)}</td>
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

export function PurchaseEditor() {
  const { data } = useData();
  const { user, can } = useSession();
  const route = useRoute();
  const [act, busy] = useAction();
  const [submitId, setSubmitId] = useState(uid);
  const prodById = useMemo(() => new Map(data.products.map((p) => [p.id, p])), [data.products]);
  const [supplierId, setSupplierId] = useState('');
  const [supInv, setSupInv] = useState('');
  const [date, setDate] = useState(todayKey);
  const [lines, setLines] = useState(() => {
    const p = route.query.product && data.products.find((x) => x.id === route.query.product);
    return p ? [{ key: uid(), productId: p.id, qty: '1', unitCost: p.lastPurchasePrice || p.costPrice ? String(p.lastPurchasePrice || p.costPrice) : '' }] : [];
  });
  const [discType, setDiscType] = useState('pct');
  const [discValue, setDiscValue] = useState('');
  const [payRows, setPayRows] = useState([]);
  const [notes, setNotes] = useState('');
  const [newProduct, setNewProduct] = useState(false);
  const [newSupplier, setNewSupplier] = useState(false);
  const [err, setErr] = useState('');
  const canPay = can('purchases.pay');

  const items = lines.map((l) => ({ qty: parseInt(l.qty, 10) || 0, unitPrice: parseFloat(l.unitCost) || 0 }));
  const { subtotal, discount, total } = billTotals(items, discType, discValue);

  function addProduct(p) {
    setLines((ls) => {
      const i = ls.findIndex((l) => l.productId === p.id);
      if (i >= 0) return ls.map((l, idx) => (idx === i ? { ...l, qty: String((parseInt(l.qty, 10) || 0) + 1) } : l));
      const c = p.lastPurchasePrice || p.costPrice;
      return [...ls, { key: uid(), productId: p.id, qty: '1', unitCost: c ? String(c) : '' }];
    });
  }
  const setLine = (key, patch) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  async function save() {
    setErr('');
    if (!supplierId) return setErr('Choose the supplier.');
    if (!lines.length) return setErr('Add at least one product.');
    const at = fromInputDate(date);
    if (!at) return setErr('Set a valid purchase date.');
    const r = await act(createPurchase, [user, {
      submitId, supplierId, supplierInvoiceNo: supInv, date: at, notes, discountType: discType, discountValue: discValue,
      items: lines.map((l) => ({ productId: l.productId, qty: l.qty, unitCost: l.unitCost })),
      payments: payRows.map((p) => ({ method: p.method, amount: p.amount, reference: p.reference }))
    }], (p) => 'Saved ' + p.purchaseNo + ' — stock increased.');
    if (r) navigate('/purchases/' + r.id); else setSubmitId(uid());
  }

  return (
    <section className="stack">
      <a href="#/purchases" className="back">← Purchases</a>
      <PageHead title="New Purchase" sub="Enter the supplier’s bill. Stock increases for every line when you save." />
      <div className="sell-layout">
        <div className="card pad stack sell-form">
          <div className="form-grid3">
            <Field label="Supplier" req id="pu-sup">
              <div className="row nowrap">
                <select id="pu-sup" className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                  <option value="">Choose supplier…</option>
                  {data.suppliers.filter((s) => !s.archived).sort((a, b) => a.name.localeCompare(b.name)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                {can('suppliers.edit') && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setNewSupplier(true)}>New</button>}
              </div>
            </Field>
            <Field label="Supplier bill no." id="pu-inv" hint="Blocks entering the same bill twice"><input id="pu-inv" className="input" value={supInv} onChange={(e) => setSupInv(e.target.value)} /></Field>
            <Field label="Purchase date" id="pu-date"><input id="pu-date" className="input" type="date" value={date} max={todayKey()} onChange={(e) => setDate(e.target.value)} /></Field>
          </div>
          <div className="row nowrap">
            <div style={{ flex: 1 }}><ProductPicker products={data.products} onPick={addProduct} id="pu-pick" /></div>
            {can('products.edit') && <button type="button" className="btn btn-ghost" onClick={() => setNewProduct(true)}><PlusIcon />New product</button>}
          </div>
          {lines.length === 0 ? <p className="note">Search and add each product on the supplier’s bill.</p> : (
            <div className="lines">
              {lines.map((l, idx) => {
                const p = prodById.get(l.productId);
                const q = parseInt(l.qty, 10) || 0;
                const c = parseFloat(l.unitCost) || 0;
                return (
                  <div key={l.key} className="line2">
                    <div className="line2-name"><span className="muted">{idx + 1}.</span> <strong>{p ? productLabel(p) : '?'}</strong><div className="muted sm">{p?.sku} • now {p?.qty} in stock</div></div>
                    <input className="input" type="number" min="1" step="1" inputMode="numeric" aria-label="Quantity" value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} />
                    <input className="input" type="number" min="0" step="any" inputMode="decimal" aria-label="Purchase price per unit" placeholder="Cost" value={l.unitCost} onChange={(e) => setLine(l.key, { unitCost: e.target.value })} />
                    <span className="num"><strong>{money(q * c)}</strong></span>
                    <button type="button" className="icon-btn" aria-label="Remove line" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><XIcon /></button>
                  </div>
                );
              })}
            </div>
          )}
          <Field label="Discount on bill" id="pu-disc">
            <div className="row nowrap">
              <Seg label="Discount type" value={discType} onChange={setDiscType} options={[['pct', '%'], ['amt', 'Rs.']]} />
              <input id="pu-disc" className="input" type="number" min="0" step="any" inputMode="decimal" value={discValue} placeholder="0" onChange={(e) => setDiscValue(e.target.value)} />
            </div>
          </Field>
          <div className="calc">
            <div className="calc-row"><span>Subtotal</span><span>{money(subtotal)}</span></div>
            <div className="calc-row"><span>Discount</span><span>− {money(discount)}</span></div>
            <div className="calc-total"><span>Purchase total</span><span className="calc-big h">{money(total)}</span></div>
          </div>
        </div>
        <div className="card pad stack sell-side">
          <h2 className="h sub-title">Payment to supplier</h2>
          {canPay ? <PaymentRows total={total} rows={payRows} onChange={setPayRows} label="Paid now (leave empty for full credit)" /> : <p className="note">Your role records purchases on credit. A manager or owner records supplier payments.</p>}
          <Field label="Notes" id="pu-notes"><input id="pu-notes" className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          {err && <p className="err-msg" role="alert">{err}</p>}
          <button type="button" className="btn btn-amber btn-wide btn-lg" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save purchase'}</button>
        </div>
      </div>
      {newProduct && <ProductForm onClose={() => setNewProduct(false)} onSaved={addProduct} />}
      {newSupplier && <SupplierForm onClose={() => setNewSupplier(false)} onSaved={(s) => setSupplierId(s.id)} />}
    </section>
  );
}

export function PurchaseDetail({ id }) {
  const { data, ledger } = useData();
  const { user, can } = useSession();
  const print = usePrint();
  const confirm = useConfirm();
  const [act] = useAction();
  const [modal, setModal] = useState(null);
  const v = ledger.purchaseViews.get(id);
  if (!v) return <Empty title="Purchase not found"><a href="#/purchases">Back</a></Empty>;
  const p = v.doc;

  async function doCancel() {
    const reason = await confirm({
      title: 'Cancel ' + p.purchaseNo + '?', danger: true, confirmText: 'Cancel purchase', reason: 'Reason', typeToConfirm: 'CANCEL',
      body: 'The purchase stays on record marked Cancelled and its items are removed from stock (only possible while they are still in stock).' + (v.paid > 0 ? ' ' + money(v.paid) + ' was paid — record the supplier refund afterwards.' : '')
    });
    if (reason) await act(cancelPurchase, [user, p.id, reason], p.purchaseNo + ' cancelled.');
  }

  return (
    <section className="stack">
      <a href="#/purchases" className="back">← Purchases</a>
      <PageHead title={p.purchaseNo} sub={fmtDate(p.date) + ' • ' + p.supplierName + (p.supplierInvoiceNo ? ' • bill ' + p.supplierInvoiceNo : '')}>
        <StatusBadge status={v.status} />
        <button type="button" className="btn btn-ghost" onClick={() => print({ kind: 'purchase', id })}><PrintIcon />Print</button>
      </PageHead>
      {v.cancelled && <p className="err-msg">Cancelled on {fmtDateTime(p.cancelledAt)} — {p.cancelReason}</p>}
      <div className="row">
        {can('purchases.pay') && v.balance > 0 && <button type="button" className="btn btn-green" onClick={() => setModal('pay')}>Pay supplier</button>}
        {can('purchases.pay') && v.refundDue > 0 && <button type="button" className="btn btn-ghost" onClick={() => setModal('refund')}>Record supplier refund ({money(v.refundDue)})</button>}
        {can('purchases.return') && !v.cancelled && <button type="button" className="btn btn-ghost" onClick={() => setModal('return')}><ReturnIcon />Return to supplier</button>}
        {can('purchases.cancel') && !v.cancelled && <button type="button" className="btn btn-ghost btn-del" onClick={doCancel}>Cancel purchase</button>}
      </div>
      <div className="detail-grid">
        <div className="card pad">
          <div className="tbl-wrap">
            <table className="rtable">
              <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Cost</th><th className="num">Amount</th><th className="num">Returned</th></tr></thead>
              <tbody>
                {p.items.map((it, idx) => (
                  <tr key={idx}><td data-label="Item"><a href={'#/products/' + it.productId}>{it.name}</a></td><td data-label="Qty" className="num">{it.qty}</td><td data-label="Cost" className="num">{money(it.unitCost)}</td><td data-label="Amount" className="num">{money(it.qty * it.unitCost)}</td><td data-label="Returned" className="num">{v.returnedQty[idx] || '—'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {p.notes && <p className="muted sm">Note: {p.notes}</p>}
        </div>
        <DocTotals v={v} kind="purchase" />
      </div>
      <h2 className="h sub-title">Supplier payments</h2>
      <PaymentsTable payments={v.payments.concat(data.payments.filter((x) => x.refId === id && x.voided))} canVoid={can('payments.void')} kind="purchase" />
      {v.returns.length > 0 && v.returns.map((r) => (
        <div key={r.id} className="card pad sm"><strong>{r.returnNo}</strong> • {fmtDate(r.date)} • {r.items.map((i) => i.name + ' × ' + i.qty).join(', ')} • <strong>{money(r.amount)}</strong> • {r.reason}</div>
      ))}
      <History entityId={id} />
      {(modal === 'pay' || modal === 'refund') && <PaymentModal kind="purchase" doc={p} view={v} refund={modal === 'refund'} onClose={() => setModal(null)} />}
      {modal === 'return' && <ReturnModal kind="purchase" doc={p} view={v} onClose={() => setModal(null)} />}
    </section>
  );
}
