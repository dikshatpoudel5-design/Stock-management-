import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { XIcon } from '../components/icons.jsx';

const ToastCtx = createContext(null);

export function ToastProvider({ children }) {
  const [list, setList] = useState([]);
  const n = useRef(0);
  const dismiss = useCallback((id) => setList((l) => l.filter((t) => t.id !== id)), []);
  const push = useCallback((kind, text, ms) => {
    const id = ++n.current;
    setList((l) => [...l.slice(-3), { id, kind, text }]);
    setTimeout(() => dismiss(id), ms || (kind === 'error' ? 9000 : 4000));
  }, [dismiss]);
  const api = useMemo(() => ({ ok: (t, ms) => push('ok', t, ms), error: (t, ms) => push('error', t, ms), info: (t, ms) => push('info', t, ms) }), [push]);
  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div className="toasts" aria-live="polite">
        {list.map((t) => (
          <div key={t.id} className={'toast toast-' + t.kind} role={t.kind === 'error' ? 'alert' : 'status'}>
            <span>{t.text}</span>
            <button type="button" className="toast-x" aria-label="Dismiss" onClick={() => dismiss(t.id)}><XIcon /></button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() { return useContext(ToastCtx); }
