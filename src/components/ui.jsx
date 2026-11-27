import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { SearchIcon, XIcon } from './icons.jsx';
import { segCls } from '../lib/utils.js';
import { STATUS_BADGE, STATUS_LABEL } from '../lib/ledger.js';
import { useToast } from '../state/toast.jsx';
import { useData } from '../state/data.jsx';

export function Stat({ cls, k, v, n, href }) {
  const body = (
    <>
      <div className="stat-k">{k}</div>
      <div className="stat-v h">{v}</div>
      {n != null && <div className="stat-n">{n}</div>}
    </>
  );
  return href
    ? <a className={'card stat stat-link' + (cls ? ' ' + cls : '')} href={href}>{body}</a>
    : <div className={'card stat' + (cls ? ' ' + cls : '')}>{body}</div>;
}

export function Msg({ cls, text, role }) {
  return text ? <p className={cls} role={role}>{text}</p> : null;
}

export function SearchBox({ id, value, onChange, placeholder, label, style, autoFocus }) {
  return (
    <div className="search" style={style}>
      <SearchIcon />
      <input id={id} className="input" type="search" autoComplete="off" aria-label={label} placeholder={placeholder}
        value={value} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

/* options: [[value, label, count?], ...] */
export function Chips({ options, value, onChange, label }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map(([v, text, count]) => {
        const on = value === v;
        return (
          <button key={v} type="button" className={'chip' + (on ? ' chip-on' : '')} aria-pressed={on} onClick={() => onChange(v)}>
            {text}{count != null && <span className="count">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/* Segmented control. options: [[value, label, extraClass?], ...] */
export function Seg({ options, value, onChange, label, labelledBy }) {
  return (
    <div className="seg" role="group" aria-label={label} aria-labelledby={labelledBy}>
      {options.map(([v, text, extra]) => (
        <button key={v} type="button" className={segCls(value === v, extra)} aria-pressed={value === v} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function DataList({ id, options }) {
  return <datalist id={id}>{options.map((o) => <option key={o} value={o} />)}</datalist>;
}

export function Field({ label, req, hint, children, id, className }) {
  return (
    <div className={'field' + (className ? ' ' + className : '')}>
      {label && <label className="label" htmlFor={id}>{label}{req && <span className="req"> *</span>}</label>}
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export function PageHead({ title, sub, children }) {
  return (
    <div className="sec-head">
      <div className="stack-xs">
        <h1 className="h sec-title">{title}</h1>
        {sub && <p className="muted">{sub}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}

export function Empty({ title, children, action }) {
  return (
    <div className="card empty">
      {title && <p className="h sub-title">{title}</p>}
      {children && <p className="muted">{children}</p>}
      {action}
    </div>
  );
}

export function StatusBadge({ status }) {
  return <span className={'badge ' + (STATUS_BADGE[status] || 'badge-muted')}>{STATUS_LABEL[status] || status}</span>;
}

export function Loading({ text = 'Loading…' }) {
  return <div className="loading" role="status"><span className="spinner" aria-hidden="true" />{text}</div>;
}

/* Renders the first `step` rows, with a "Show more" button. */
export function useShowMore(rows, step = 50) {
  const [n, setN] = useState(step);
  const shown = rows.slice(0, n);
  const more = rows.length > n
    ? <div className="row center"><button type="button" className="btn btn-ghost" onClick={() => setN((x) => x + step * 4)}>Show more ({rows.length - n} more)</button></div>
    : null;
  return [shown, more];
}

export function Modal({ title, onClose, children, wide, footer }) {
  const id = useId();
  const ref = useRef(null);
  // Keep the latest onClose without re-running the mount effect (which would steal focus on every parent render).
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') closeRef.current(); };
    document.addEventListener('keydown', onKey);
    const prev = document.activeElement;
    ref.current?.querySelector('input,select,textarea,button:not(.modal-x)')?.focus();
    document.body.classList.add('modal-open');
    return () => { document.removeEventListener('keydown', onKey); document.body.classList.remove('modal-open'); prev?.focus?.(); };
  }, []);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className={'modal' + (wide ? ' modal-wide' : '')} role="dialog" aria-modal="true" aria-labelledby={id}>
        <div className="modal-head">
          <h2 id={id} className="h sub-title">{title}</h2>
          <button type="button" className="icon-btn modal-x" aria-label="Close" onClick={onClose}><XIcon /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/* ---------- confirm dialog (promise based) ---------- */
const ConfirmCtx = createContext(null);

export function ConfirmProvider({ children }) {
  const [req, setReq] = useState(null);
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  const confirm = useCallback((opts) => new Promise((resolve) => { setReason(''); setTyped(''); setReq({ ...opts, resolve }); }), []);
  const close = (v) => { req?.resolve(v); setReq(null); };
  const blocked = (req?.reason && !reason.trim()) || (req?.typeToConfirm && typed.trim().toUpperCase() !== req.typeToConfirm);
  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      {req && (
        <Modal title={req.title} onClose={() => close(false)} footer={(
          <>
            <button type="button" className="btn btn-ghost" onClick={() => close(false)}>{req.cancelText || 'Cancel'}</button>
            <button type="button" className={'btn ' + (req.danger ? 'btn-danger' : 'btn-amber')} disabled={blocked}
              onClick={() => close(req.reason ? reason.trim() : true)}>{req.confirmText || 'Confirm'}</button>
          </>
        )}>
          <div className="stack-sm">
            {typeof req.body === 'string' ? <p>{req.body}</p> : req.body}
            {req.reason && (
              <Field label={req.reason} req id="confirm-reason">
                <input id="confirm-reason" className="input" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
              </Field>
            )}
            {req.typeToConfirm && (
              <Field label={'Type ' + req.typeToConfirm + ' to confirm'} id="confirm-typed">
                <input id="confirm-typed" className="input" value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} />
              </Field>
            )}
          </div>
        </Modal>
      )}
    </ConfirmCtx.Provider>
  );
}

export function useConfirm() { return useContext(ConfirmCtx); }

/* Runs a data service with busy state, success / error toasts and double-click protection. */
export function useAction() {
  const { run } = useData();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const act = useCallback(async (fn, args, okText) => {
    if (lock.current) return null;
    lock.current = true;
    setBusy(true);
    try {
      const r = await run(fn, ...args);
      if (okText) toast.ok(typeof okText === 'function' ? okText(r) : okText);
      return r ?? true;
    } catch (e) {
      if (e?.code !== 'maybe_duplicate') toast.error(e?.message || 'Something went wrong. Nothing was saved.');
      if (e?.code === 'maybe_duplicate') throw e;
      return null;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, [run, toast]);
  return [act, busy];
}
