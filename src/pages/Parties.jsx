import { useState } from 'react';
import { Chips, Empty, Field, Modal, PageHead, SearchBox, Seg, Stat, StatusBadge, useAction, useConfirm, useShowMore } from '../components/ui.jsx';
import { EditIcon, PlusIcon, PrintIcon } from '../components/icons.jsx';
import { useData } from '../state/data.jsx';
import { useSession } from '../state/session.js';
import { usePrint } from '../print/printing.js';
import { addPartyPayment, createCustomer, createSupplier, setPartyArchived, updateCustomer, updateSupplier } from '../db/services.js';
import { allocate, openDocsOf } from '../lib/ledger.js';
import { daysBetween, dayKey, fmtDate, fmtDateTime, fromInputDateTime, matches, METHOD_SHORT, money, normPhone, nowIso, PAY_METHODS, sumBy, toInputDateTime, todayKey, tokensOf, uid } from '../lib/utils.js';

/* ---------------- forms ---------------- */
export function CustomerForm({ customer, onClose, onSaved }) {
  const { user } = useSession();
  const [act, busy] = useAction();
  const [submitId] = useState(uid);
  const [f, setF] = useState(() => customer ? { ...customer } : { name: '', phone: '', address: '', vehicle: '', notes: '' });
  const bind = (k) => ({ value: f[k] || '', onChange: (e) => setF((x) => ({ ...x, [k]: e.target.value })) });
  async function save(e) {
    e.preventDefault();
    const r = customer ? await act(updateCustomer, [user, customer.id, f], 'Customer updated.') : await act(createCustomer, [user, { ...f, submitId }], (c) => 'Added ' + c.name + '.');
    if (r) { onSaved?.(r); onClose(); }
  }
  return (
    <Modal title={customer ? 'Edit customer' : 'Add customer'} onClose={onClose}
      footer={<><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="submit" form="cust-form" className="btn btn-amber" disabled={busy}>Save</button></>}>
      <form id="cust-form" className="stack-sm" onSubmit={save} noValidate>
        <div className="form-grid">
          <Field label="Full name" req id="cf-name"><input id="cf-name" className="input" {...bind('name')} /></Field>
          <Field label="Phone" id="cf-phone"><input id="cf-phone" className="input" type="tel" inputMode="tel" placeholder="98XXXXXXXX" {...bind('phone')} /></Field>
          <Field label="Address" id="cf-addr"><input id="cf-addr" className="input" {...bind('address')} /></Field>
          <Field label="Vehicle details" id="cf-veh"><input id="cf-veh" className="input" placeholder="Model / number plate" {...bind('vehicle')} /></Field>
        </div>
        <Field label="Notes" id="cf-notes"><textarea id="cf-notes" className="input textarea" rows="2" {...bind('notes')} /></Field>
      </form>
    </Modal>
  );
}

export function SupplierForm({ supplier, onClose, onSaved }) {
  const { user } = useSession();
  const [act, busy] = useAction();
  const [submitId] = useState(uid);
  const [f, setF] = useState(() => supplier ? { ...supplier } : { name: '', contactPerson: '', phone: '', address: '', pan: '', vatRegistered: false, notes: '' });
  const bind = (k) => ({ value: f[k] || '', onChange: (e) => setF((x) => ({ ...x, [k]: e.target.value })) });
  async function save(e) {
    e.preventDefault();
    const r = supplier ? await act(updateSupplier, [user, supplier.id, f], 'Supplier updated.') : await act(createSupplier, [user, { ...f, submitId }], (s) => 'Added supplier ' + s.name + '.');
    if (r) { onSaved?.(r); onClose(); }
  }
  return (
    <Modal title={supplier ? 'Edit supplier' : 'Add supplier'} onClose={onClose}
      footer={<><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="submit" form="sup-form" className="btn btn-amber" disabled={busy}>Save</button></>}>
      <form id="sup-form" className="stack-sm" onSubmit={save} noValidate>
        <div className="form-grid">
          <Field label="Supplier / company name" req id="sf-name"><input id="sf-name" className="input" {...bind('name')} /></Field>
          <Field label="Contact person" id="sf-cp"><input id="sf-cp" className="input" {...bind('contactPerson')} /></Field>
          <Field label="Phone" id="sf-phone"><input id="sf-phone" className="input" type="tel" {...bind('phone')} /></Field>
          <Field label="Address" id="sf-addr"><input id="sf-addr" className="input" {...bind('address')} /></Field>
          <Field label="PAN / VAT number" id="sf-pan" hint="9 digits"><input id="sf-pan" className="input" inputMode="numeric" maxLength={9} {...bind('pan')} /></Field>
          <label className="check" style={{ alignSelf: 'end' }}><input type="checkbox" checked={!!f.vatRegistered} onChange={(e) => setF((x) => ({ ...x, vatRegistered: e.target.checked }))} /> VAT registered</label>
        </div>
        <Field label="Notes" id="sf-notes"><textarea id="sf-notes" className="input textarea" rows="2" {...bind('notes')} /></Field>
      </form>
    </Modal>
  );
}

/* Lump-sum payment applied to the oldest open bills first. */
function PartyPaymentModal({ partyType, party, onClose }) {
  const { ledger } = useData();
  const { user } = useSession();
  const [act, busy] = useAction();
  const [submitId, setSubmitId] = useState(uid);
  const views = partyType === 'customer' ? ledger.saleViews : ledger.purchaseViews;
  const open = openDocsOf(views, partyType === 'customer' ? 'customerId' : 'supplierId', party.id);
  const due = sumBy(open, (v) => v.balance);
  const [method, setMethod] = useState('cash');
  const [amount, setAmount] = useState(String(due));
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [at, setAt] = useState(() => toInputDateTime(nowIso()));
  const { allocations, unallocated } = allocate(open, parseFloat(amount) || 0);

  async function save(e) {
    e.preventDefault();
    const r = await act(addPartyPayment, [user, { partyType, partyId: party.id, method, amount, reference, note, at: fromInputDateTime(at), submitId }],
      (x) => x.receiptNo + ': ' + money(amount) + ' applied to ' + x.allocations.length + ' bill(s).');
    if (r) onClose(); else setSubmitId(uid());
  }
  return (
    <Modal title={(partyType === 'customer' ? 'Receive payment from ' : 'Pay ') + party.name} onClose={onClose}
      footer={<><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="submit" form="pp-form" className="btn btn-green" disabled={busy || !open.length}>Save payment</button></>}>
      <form id="pp-form" className="stack-sm" onSubmit={save} noValidate>
        <p className="readout">Total outstanding: <strong>{money(due)}</strong> on {open.length} bill(s). Payment is applied to the oldest bills first.</p>
        <Field label="Method"><Seg label="Method" value={method} onChange={setMethod} options={PAY_METHODS} /></Field>
        <div className="form-grid">
          <Field label="Amount (Rs.)" id="pp-amt"><input id="pp-amt" className="input" type="number" min="0" step="any" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Date & time" id="pp-at"><input id="pp-at" className="input" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></Field>
        </div>
        <Field label="Reference" id="pp-ref"><input id="pp-ref" className="input" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        <Field label="Note" id="pp-note"><input id="pp-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {allocations.length > 0 && (
          <div className="note">
            Will be applied to: {allocations.map((a) => { const d = views.get(a.id).doc; return (d.invoiceNo || d.purchaseNo) + ' ' + money(a.amount); }).join(', ')}
            {unallocated > 0 && <div className="err-text">{money(unallocated)} is more than the outstanding balance.</div>}
          </div>
        )}
      </form>
    </Modal>
  );
}

/* ---------------- customers ---------------- */
export function CustomersPage() {
  const { data, ledger } = useData();
  const { can } = useSession();
  const print = usePrint();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [adding, setAdding] = useState(false);
  const toks = tokensOf(q);
  const all = data.customers.filter((c) => matches(c.name + ' ' + c.phone + ' ' + normPhone(c.phone) + ' ' + c.address + ' ' + c.vehicle, toks));
  const tot = (c) => ledger.customerTotals.get(c.id) || { billed: 0, paid: 0, due: 0, openDocs: 0 };
  const rows = all.filter((c) => (filter === 'archived' ? c.archived : !c.archived) && (filter !== 'due' || tot(c).due > 0))
    .sort((a, b) => tot(b).due - tot(a).due || a.name.localeCompare(b.name));
  const [shown, more] = useShowMore(rows, 60);
  const totalDue = sumBy(data.customers, (c) => tot(c).due);

  return (
    <section className="stack">
      <PageHead title="Customers" sub="Balances are calculated from invoices, payments and returns.">
        <button type="button" className="btn btn-ghost" onClick={() => print({ kind: 'dues' })}><PrintIcon />Print dues list</button>
        {can('customers.edit') && <button type="button" className="btn btn-amber" onClick={() => setAdding(true)}><PlusIcon />Add customer</button>}
      </PageHead>
      <div className="stats">
        <Stat k="Customers" v={data.customers.filter((c) => !c.archived).length} />
        <Stat cls="stat-due" k="Total customer credit" v={money(totalDue)} n={data.customers.filter((c) => tot(c).due > 0).length + ' customers owe'} />
        <Stat cls="stat-online" k="Refunds owed to customers" v={money(sumBy(data.customers, (c) => tot(c).refundDue || 0))} />
      </div>
      <div className="card pad stack-sm">
        <SearchBox id="cust-search" value={q} onChange={setQ} placeholder="Search by name or phone" label="Search customers" />
        <Chips label="Filter" value={filter} onChange={setFilter} options={[['all', 'All'], ['due', 'With balance due'], ['archived', 'Archived']]} />
      </div>
      {rows.length === 0 ? <Empty>{data.customers.length ? 'No customers match.' : 'Customers are added automatically when you make a sale, or add one here.'}</Empty> : (
        <div className="tbl-wrap">
          <table className="rtable">
            <thead><tr><th>Customer</th><th>Phone</th><th>Vehicle</th><th className="num">Total billed</th><th className="num">Balance due</th><th>Oldest due</th></tr></thead>
            <tbody>
              {shown.map((c) => {
                const t = tot(c);
                return (
                  <tr key={c.id}>
                    <td data-label="Customer"><a className="strong-link" href={'#/customers/' + c.id}>{c.name}</a><div className="muted sm">{c.address}</div></td>
                    <td data-label="Phone">{c.phone ? <a href={'tel:' + c.phone}>{c.phone}</a> : '—'}</td>
                    <td data-label="Vehicle" className="sm">{c.vehicle || '—'}</td>
                    <td data-label="Billed" className="num">{money(t.billed)}</td>
                    <td data-label="Due" className={'num ' + (t.due > 0 ? 'due-text' : '')}><strong>{money(t.due)}</strong></td>
                    <td data-label="Oldest due" className="sm">{t.oldestDue ? fmtDate(t.oldestDue) + ' (' + daysBetween(dayKey(t.oldestDue), todayKey()) + ' days)' : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {more}
      {adding && <CustomerForm onClose={() => setAdding(false)} />}
    </section>
  );
}

function PartyPayments({ partyId }) {
  const { data } = useData();
  const list = data.payments.filter((p) => p.partyId === partyId);
  const [shown, more] = useShowMore(list, 30);
  if (!list.length) return <p className="muted">No payments yet.</p>;
  return (
    <>
      <div className="tbl-wrap">
        <table className="rtable">
          <thead><tr><th>Receipt</th><th>Date</th><th>Bill</th><th>Method</th><th>Reference</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.id} className={p.voided ? 'row-muted' : ''}>
                <td data-label="Receipt" className="mono">{p.receiptNo}{p.voided && <span className="badge badge-muted">Void</span>}</td>
                <td data-label="Date" className="sm">{fmtDateTime(p.at)}</td>
                <td data-label="Bill"><a href={'#/' + (p.refType === 'sale' ? 'sales' : 'purchases') + '/' + p.refId}>{p.refNo}</a></td>
                <td data-label="Method">{METHOD_SHORT[p.method]}</td>
                <td data-label="Reference" className="sm">{p.reference || '—'}</td>
                <td data-label="Amount" className="num">{(p.refType === 'sale' ? p.direction === 'out' : p.direction === 'in') ? 'Refund −' : ''}{money(p.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {more}
    </>
  );
}

function PartyDocs({ views, partyKey, partyId, base }) {
  const list = [...views.values()].filter((v) => v.doc[partyKey] === partyId).sort((a, b) => (a.doc.date < b.doc.date ? 1 : -1));
  const [shown, more] = useShowMore(list, 30);
  if (!list.length) return <p className="muted">No bills yet.</p>;
  return (
    <>
      <div className="tbl-wrap">
        <table className="rtable">
          <thead><tr><th>Bill</th><th>Date</th><th>Items</th><th className="num">Net</th><th className="num">Paid</th><th className="num">Balance</th><th>Status</th></tr></thead>
          <tbody>
            {shown.map((v) => (
              <tr key={v.id} className={v.cancelled ? 'row-muted' : ''}>
                <td data-label="Bill"><a className="strong-link" href={'#/' + base + '/' + v.id}>{v.doc.invoiceNo || v.doc.purchaseNo}</a></td>
                <td data-label="Date" className="sm">{fmtDate(v.doc.date)}</td>
                <td data-label="Items" className="sm">{v.doc.items.map((i) => i.name + ' × ' + i.qty).join(', ')}</td>
                <td data-label="Net" className="num">{money(v.net)}</td>
                <td data-label="Paid" className="num">{money(v.paid)}</td>
                <td data-label="Balance" className={'num ' + (v.balance > 0 ? 'due-text' : '')}>{money(v.balance)}</td>
                <td data-label="Status"><StatusBadge status={v.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {more}
    </>
  );
}

function ArchiveButton({ store, party }) {
  const { user } = useSession();
  const confirm = useConfirm();
  const [act] = useAction();
  async function go() {
    const ok = await confirm({ title: (party.archived ? 'Restore ' : 'Archive ') + party.name + '?', body: party.archived ? 'They will appear in lists again.' : 'Archived records are hidden from pickers. All bills and payments are kept.', confirmText: party.archived ? 'Restore' : 'Archive', danger: !party.archived });
    if (ok) await act(setPartyArchived, [user, store, party.id, !party.archived], party.archived ? 'Restored.' : 'Archived.');
  }
  return <button type="button" className="btn btn-ghost" onClick={go}>{party.archived ? 'Restore' : 'Archive'}</button>;
}

export function CustomerDetail({ id }) {
  const { data, ledger } = useData();
  const { can } = useSession();
  const print = usePrint();
  const [modal, setModal] = useState(null);
  const c = data.customers.find((x) => x.id === id);
  if (!c) return <Empty title="Customer not found"><a href="#/customers">Back</a></Empty>;
  const t = ledger.customerTotals.get(id) || { billed: 0, paid: 0, due: 0, refundDue: 0 };
  return (
    <section className="stack">
      <a href="#/customers" className="back">← Customers</a>
      <PageHead title={c.name} sub={[c.phone, c.address, c.vehicle].filter(Boolean).join(' • ') || 'No contact details'}>
        <button type="button" className="btn btn-ghost" onClick={() => print({ kind: 'statement', partyType: 'customer', id })}><PrintIcon />Statement</button>
        {can('customers.edit') && <ArchiveButton store="customers" party={c} />}
        {can('customers.edit') && <button type="button" className="btn btn-ghost" onClick={() => setModal('edit')}><EditIcon />Edit</button>}
        {can('payments.receive') && t.due > 0 && <button type="button" className="btn btn-green" onClick={() => setModal('pay')}>Receive payment</button>}
        {can('sales.create') && <a className="btn btn-amber" href="#/sales/new">New sale</a>}
      </PageHead>
      {c.archived && <p className="note">This customer is archived.</p>}
      <div className="stats4">
        <Stat k="Total billed" v={money(t.billed)} />
        <Stat cls="stat-cash" k="Total paid" v={money(t.paid)} />
        <Stat cls="stat-due" k="Balance due" v={money(t.due)} n={t.oldestDue ? 'since ' + fmtDate(t.oldestDue) : ''} />
        <Stat cls="stat-online" k="Refund owed to customer" v={money(t.refundDue || 0)} />
      </div>
      {c.notes && <p className="note">{c.notes}</p>}
      <h2 className="h sub-title">Invoices</h2>
      <PartyDocs views={ledger.saleViews} partyKey="customerId" partyId={id} base="sales" />
      <h2 className="h sub-title">Payment history</h2>
      <PartyPayments partyId={id} />
      {modal === 'edit' && <CustomerForm customer={c} onClose={() => setModal(null)} />}
      {modal === 'pay' && <PartyPaymentModal partyType="customer" party={c} onClose={() => setModal(null)} />}
    </section>
  );
}

/* ---------------- suppliers ---------------- */
export function SuppliersPage() {
  const { data, ledger } = useData();
  const { can } = useSession();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [adding, setAdding] = useState(false);
  const toks = tokensOf(q);
  const tot = (s) => ledger.supplierTotals.get(s.id) || { billed: 0, paid: 0, due: 0 };
  const rows = data.suppliers.filter((s) => matches(s.name + ' ' + s.phone + ' ' + s.pan + ' ' + s.contactPerson, toks))
    .filter((s) => (filter === 'archived' ? s.archived : !s.archived) && (filter !== 'due' || tot(s).due > 0))
    .sort((a, b) => tot(b).due - tot(a).due || a.name.localeCompare(b.name));
  return (
    <section className="stack">
      <PageHead title="Suppliers" sub="Who you buy from, what you owe them, and PAN / VAT details.">
        {can('suppliers.edit') && <button type="button" className="btn btn-amber" onClick={() => setAdding(true)}><PlusIcon />Add supplier</button>}
      </PageHead>
      <div className="stats">
        <Stat k="Suppliers" v={data.suppliers.filter((s) => !s.archived).length} />
        <Stat cls="stat-due" k="Total owed to suppliers" v={money(sumBy(data.suppliers, (s) => tot(s).due))} />
        <Stat cls="stat-cash" k="Paid to suppliers (all time)" v={money(sumBy(data.suppliers, (s) => tot(s).paid))} />
      </div>
      <div className="card pad stack-sm">
        <SearchBox id="sup-search" value={q} onChange={setQ} placeholder="Search name, phone or PAN" label="Search suppliers" />
        <Chips label="Filter" value={filter} onChange={setFilter} options={[['all', 'All'], ['due', 'We owe'], ['archived', 'Archived']]} />
      </div>
      {rows.length === 0 ? <Empty>{data.suppliers.length ? 'No suppliers match.' : 'No suppliers yet.'}</Empty> : (
        <div className="tbl-wrap">
          <table className="rtable">
            <thead><tr><th>Supplier</th><th>Phone</th><th>PAN / VAT</th><th className="num">Purchased</th><th className="num">We owe</th></tr></thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id}>
                  <td data-label="Supplier"><a className="strong-link" href={'#/suppliers/' + s.id}>{s.name}</a><div className="muted sm">{s.contactPerson}</div></td>
                  <td data-label="Phone">{s.phone || '—'}</td>
                  <td data-label="PAN">{s.pan || '—'}{s.vatRegistered && <span className="badge badge-online">VAT</span>}</td>
                  <td data-label="Purchased" className="num">{money(tot(s).billed)}</td>
                  <td data-label="We owe" className={'num ' + (tot(s).due > 0 ? 'due-text' : '')}><strong>{money(tot(s).due)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {adding && <SupplierForm onClose={() => setAdding(false)} />}
    </section>
  );
}

export function SupplierDetail({ id }) {
  const { data, ledger } = useData();
  const { can } = useSession();
  const print = usePrint();
  const [modal, setModal] = useState(null);
  const s = data.suppliers.find((x) => x.id === id);
  if (!s) return <Empty title="Supplier not found"><a href="#/suppliers">Back</a></Empty>;
  const t = ledger.supplierTotals.get(id) || { billed: 0, paid: 0, due: 0, refundDue: 0 };
  return (
    <section className="stack">
      <a href="#/suppliers" className="back">← Suppliers</a>
      <PageHead title={s.name} sub={[s.contactPerson, s.phone, s.address, s.pan && 'PAN ' + s.pan + (s.vatRegistered ? ' (VAT)' : '')].filter(Boolean).join(' • ')}>
        <button type="button" className="btn btn-ghost" onClick={() => print({ kind: 'statement', partyType: 'supplier', id })}><PrintIcon />Statement</button>
        {can('suppliers.edit') && <ArchiveButton store="suppliers" party={s} />}
        {can('suppliers.edit') && <button type="button" className="btn btn-ghost" onClick={() => setModal('edit')}><EditIcon />Edit</button>}
        {can('purchases.pay') && t.due > 0 && <button type="button" className="btn btn-green" onClick={() => setModal('pay')}>Pay supplier</button>}
        {can('purchases.create') && <a className="btn btn-amber" href="#/purchases/new">New purchase</a>}
      </PageHead>
      <div className="stats4">
        <Stat k="Total purchased" v={money(t.billed)} />
        <Stat cls="stat-cash" k="Total paid" v={money(t.paid)} />
        <Stat cls="stat-due" k="We owe" v={money(t.due)} />
        <Stat cls="stat-online" k="Supplier owes us (refund)" v={money(t.refundDue || 0)} />
      </div>
      {s.notes && <p className="note">{s.notes}</p>}
      <h2 className="h sub-title">Purchases</h2>
      <PartyDocs views={ledger.purchaseViews} partyKey="supplierId" partyId={id} base="purchases" />
      <h2 className="h sub-title">Payment history</h2>
      <PartyPayments partyId={id} />
      {modal === 'edit' && <SupplierForm supplier={s} onClose={() => setModal(null)} />}
      {modal === 'pay' && <PartyPaymentModal partyType="supplier" party={s} onClose={() => setModal(null)} />}
    </section>
  );
}
