/* Reusable inputs: product search, customer chooser, split-payment editor. */
import { useId, useMemo, useState } from 'react';
import { SearchIcon, XIcon, PlusIcon } from './icons.jsx';
import { Field, Seg } from './ui.jsx';
import { matches, money, normPhone, PAY_METHODS, productLabel, round2, tokensOf } from '../lib/utils.js';
import { paymentStatus, STATUS_LABEL } from '../lib/ledger.js';

/* Type-to-search product chooser with keyboard support. */
export function ProductPicker({ products, onPick, placeholder = 'Search size, brand, SKU or rack…', showStock = true, priceOf, autoFocus, id }) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const listId = useId();
  const toks = tokensOf(q);
  const results = useMemo(() => {
    if (!toks.length) return [];
    return products
      .filter((p) => !p.archived && matches([p.sku, p.size, p.brand, p.name, p.rack, p.category, p.vehicleType].join(' '), toks))
      .slice(0, 12);
  }, [products, q]); // eslint-disable-line react-hooks/exhaustive-deps

  function pick(p) {
    onPick(p);
    setQ('');
    setActive(0);
  }

  function onKey(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(results.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (results[active]) pick(results[active]); }
    else if (e.key === 'Escape') setQ('');
  }

  return (
    <div className="picker">
      <div className="search">
        <SearchIcon />
        <input id={id} className="input" type="search" autoComplete="off" placeholder={placeholder} value={q} autoFocus={autoFocus}
          role="combobox" aria-expanded={open && results.length > 0} aria-controls={listId} aria-label="Search products"
          aria-activedescendant={results[active] ? listId + '-' + active : undefined}
          onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
          onChange={(e) => { setQ(e.target.value); setActive(0); setOpen(true); }} onKeyDown={onKey} />
      </div>
      {open && toks.length > 0 && (
        <ul className="picker-list" id={listId} role="listbox">
          {results.length === 0 && <li className="picker-empty">No product matches “{q}”.</li>}
          {results.map((p, i) => (
            <li key={p.id} id={listId + '-' + i} role="option" aria-selected={i === active}
              className={'picker-item' + (i === active ? ' picker-on' : '')}
              onMouseDown={(e) => { e.preventDefault(); pick(p); }} onMouseEnter={() => setActive(i)}>
              <span>
                <strong>{productLabel(p)}</strong>
                <span className="muted sm"> • {p.sku}{p.rack ? ' • Rack ' + p.rack : ''}</span>
              </span>
              <span className="picker-meta">
                {priceOf && <span>{money(priceOf(p))}</span>}
                {showStock && <span className={'badge ' + (p.qty > 0 ? 'badge-ok' : 'badge-out')}>{p.qty > 0 ? p.qty + ' in stock' : 'Out of stock'}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* value: null | { id } | { name, phone, address, vehicle } */
export function CustomerPicker({ customers, totals, value, onChange, required }) {
  const [q, setQ] = useState('');
  const toks = tokensOf(q);
  const chosen = value?.id ? customers.find((c) => c.id === value.id) : null;
  const results = toks.length ? customers.filter((c) => !c.archived && matches(c.name + ' ' + c.phone + ' ' + normPhone(c.phone), toks)).slice(0, 8) : [];

  if (chosen) {
    const due = totals?.get(chosen.id)?.due || 0;
    return (
      <div className="chosen">
        <div>
          <strong>{chosen.name}</strong> <span className="muted sm">{chosen.phone || 'no phone'}{chosen.address ? ' • ' + chosen.address : ''}</span>
          {due > 0 && <div className="sm due-text">Existing balance due: {money(due)}</div>}
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(null)}>Change</button>
      </div>
    );
  }

  const v = value || {};
  const set = (patch) => onChange({ ...v, ...patch });
  return (
    <div className="stack-sm">
      <div className="picker">
        <div className="search">
          <SearchIcon />
          <input className="input" type="search" autoComplete="off" placeholder="Find existing customer by name or phone…" aria-label="Find customer" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {toks.length > 0 && (
          <ul className="picker-list" role="listbox">
            {results.length === 0 && <li className="picker-empty">No saved customer matches — fill in the new customer below.</li>}
            {results.map((c) => (
              <li key={c.id} role="option" aria-selected="false" className="picker-item" onMouseDown={(e) => { e.preventDefault(); onChange({ id: c.id }); setQ(''); }}>
                <span><strong>{c.name}</strong> <span className="muted sm">{c.phone}</span></span>
                {(totals?.get(c.id)?.due || 0) > 0 && <span className="badge badge-due">Due {money(totals.get(c.id).due)}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="form-grid">
        <Field label="Customer name" req={required} id="cust-name">
          <input id="cust-name" className="input" autoComplete="off" placeholder="Walk-in if left blank" value={v.name || ''} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Phone" req={required} id="cust-phone">
          <input id="cust-phone" className="input" type="tel" inputMode="tel" autoComplete="off" placeholder="98XXXXXXXX" value={v.phone || ''} onChange={(e) => set({ phone: e.target.value })} />
        </Field>
        <Field label="Address" id="cust-addr">
          <input id="cust-addr" className="input" value={v.address || ''} onChange={(e) => set({ address: e.target.value })} />
        </Field>
        <Field label="Vehicle (optional)" id="cust-veh">
          <input id="cust-veh" className="input" placeholder="e.g. Bajaj Pulsar BA 12 PA 3456" value={v.vehicle || ''} onChange={(e) => set({ vehicle: e.target.value })} />
        </Field>
      </div>
    </div>
  );
}

export const emptyPayment = (method = 'cash', amount = '') => ({ key: Math.random().toString(36).slice(2), method, amount, reference: '' });

/* Split payment editor. rows: [{key, method, amount, reference}] */
export function PaymentRows({ total, rows, onChange, allowCredit = true, label = 'Payment received now' }) {
  const paid = round2(rows.reduce((a, r) => a + (parseFloat(r.amount) || 0), 0));
  const remaining = round2(total - paid);
  const status = paymentStatus(total, paid, false);
  const setRow = (key, patch) => onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const fill = (method) => onChange([{ ...emptyPayment(method, String(total)) }]);

  return (
    <div className="stack-sm">
      <div className="row between">
        <span className="label">{label}</span>
        <div className="row">
          {PAY_METHODS.map(([m, l]) => <button key={m} type="button" className="btn btn-ghost btn-xs" onClick={() => fill(m)} disabled={!(total > 0)}>Full {l}</button>)}
          {allowCredit && <button type="button" className="btn btn-ghost btn-xs" onClick={() => onChange([])}>All credit</button>}
        </div>
      </div>
      {rows.map((r, i) => (
        <div key={r.key} className="pay-row">
          <Seg label={'Payment ' + (i + 1) + ' method'} value={r.method} onChange={(m) => setRow(r.key, { method: m })} options={PAY_METHODS} />
          <input className="input" type="number" min="0" step="any" inputMode="decimal" aria-label={'Payment ' + (i + 1) + ' amount'} placeholder="Amount"
            value={r.amount} onChange={(e) => setRow(r.key, { amount: e.target.value })} />
          <input className="input" aria-label={'Payment ' + (i + 1) + ' reference'} placeholder={r.method === 'cash' ? 'Note (optional)' : 'Txn / cheque ref.'} maxLength={80}
            value={r.reference} onChange={(e) => setRow(r.key, { reference: e.target.value })} />
          <button type="button" className="icon-btn" aria-label={'Remove payment ' + (i + 1)} onClick={() => onChange(rows.filter((x) => x.key !== r.key))}><XIcon /></button>
        </div>
      ))}
      <div className="row">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([...rows, emptyPayment(rows.length ? 'qr' : 'cash', remaining > 0 ? String(remaining) : '')])}>
          <PlusIcon />{rows.length ? 'Add another method (split)' : 'Add payment'}
        </button>
      </div>
      <div className="pay-sum">
        <div><span className="k">Total</span><strong>{money(total)}</strong></div>
        <div><span className="k">Paid now</span><strong>{money(paid)}</strong></div>
        <div className={remaining > 0 ? 'due-text' : remaining < 0 ? 'err-text' : ''}><span className="k">{remaining < 0 ? 'Over by' : 'Remaining (credit)'}</span><strong>{money(Math.abs(remaining))}</strong></div>
        <div><span className="k">Status</span><strong>{!(total > 0) ? '—' : remaining < 0 ? 'Too much' : STATUS_LABEL[status]}</strong></div>
      </div>
    </div>
  );
}
