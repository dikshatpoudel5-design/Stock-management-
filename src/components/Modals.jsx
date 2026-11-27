import { useState } from 'react';
import { Msg, Seg } from './ui.jsx';
import { money, nowLocal } from '../lib/utils.js';

function Overlay({ onClose, labelledBy, children }) {
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
        {children}
      </div>
    </div>
  );
}

export function DeleteModal({ label, onConfirm, onClose }) {
  return (
    <Overlay onClose={onClose} labelledBy="del-h">
      <h2 id="del-h" className="h sub-title">Delete this tyre?</h2>
      <p>{label}</p>
      <p className="muted sm">The entry is removed from stock. Saved bills are not affected.</p>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-danger" autoFocus onClick={onConfirm}>Delete</button>
      </div>
    </Overlay>
  );
}

export function SettleModal({ title, amount, onConfirm, onClose }) {
  const [method, setMethod] = useState('cash');
  const [at, setAt] = useState(nowLocal);
  const [err, setErr] = useState('');

  function confirm() {
    const d = new Date(at);
    if (!at || Number.isNaN(d.getTime())) return setErr('Set the payment date and time.');
    onConfirm(method, d.toISOString());
  }

  return (
    <Overlay onClose={onClose} labelledBy="set-h">
      <h2 id="set-h" className="h sub-title">{title}</h2>
      <p>Amount received: <strong>{money(amount)}</strong></p>
      <div className="field">
        <span className="label" id="sm-l">Paid by</span>
        <Seg labelledBy="sm-l" value={method} onChange={setMethod} options={[['cash', 'Cash'], ['online', 'Online / Bank']]} />
      </div>
      <div className="field">
        <label className="label" htmlFor="m-at">Payment date &amp; time</label>
        <input id="m-at" className="input" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
      </div>
      <Msg cls="err-msg" text={err} role="alert" />
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-green" autoFocus onClick={confirm}>Mark as Paid</button>
      </div>
    </Overlay>
  );
}
