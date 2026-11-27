/* Loads all business records from IndexedDB into memory and keeps every open
 * tab in sync. Screens read from here; every change goes through run(),
 * which calls a service (one atomic transaction) and then reloads. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { readAll } from '../db/idb.js';
import { initDatabase } from '../db/init.js';
import { writeFolderBackup } from '../db/backup.js';
import { DEFAULT_SETTINGS } from '../db/services.js';
import { buildLedger } from '../lib/ledger.js';

const LOAD = ['meta', 'users', 'products', 'stockMovements', 'customers', 'suppliers', 'sales', 'purchases', 'payments', 'returns', 'expenses', 'auditLog'];
const DataCtx = createContext(null);

function shape(raw) {
  const byDate = (k) => (a, b) => (a[k] < b[k] ? 1 : a[k] > b[k] ? -1 : 0);
  return {
    settings: { ...DEFAULT_SETTINGS, ...(raw.meta.find((m) => m.id === 'settings') || {}) },
    // Password hashes stay in the database; screens never need them.
    users: raw.users.map(({ hash, salt, ...u }) => u),
    products: raw.products,
    stockMovements: raw.stockMovements.sort(byDate('createdAt')),
    customers: raw.customers,
    suppliers: raw.suppliers,
    sales: raw.sales.sort(byDate('date')),
    purchases: raw.purchases.sort(byDate('date')),
    payments: raw.payments.sort(byDate('at')),
    returns: raw.returns.sort(byDate('date')),
    expenses: raw.expenses.sort(byDate('date')),
    auditLog: raw.auditLog.sort(byDate('at'))
  };
}

export function DataProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', data: null, init: null, error: null });
  const channel = useRef(null);
  const backupTimer = useRef(null);

  const reload = useCallback(async () => {
    const raw = await readAll(LOAD);
    setState((s) => ({ ...s, status: 'ready', data: shape(raw) }));
  }, []);

  useEffect(() => {
    let alive = true;
    initDatabase()
      .then(async (init) => {
        const raw = await readAll(LOAD);
        if (alive) setState({ status: 'ready', data: shape(raw), init, error: null });
        writeFolderBackup().catch(() => {});
      })
      .catch((error) => alive && setState({ status: 'error', data: null, init: null, error }));
    try {
      channel.current = new BroadcastChannel('kheral-db');
      channel.current.onmessage = () => { reload().catch(() => {}); };
    } catch { /* BroadcastChannel unsupported: other tabs refresh on focus */ }
    const onFocus = () => { reload().catch(() => {}); };
    window.addEventListener('focus', onFocus);
    return () => {
      alive = false;
      window.removeEventListener('focus', onFocus);
      channel.current?.close();
    };
  }, [reload]);

  /* Run a service, then refresh all screens (this tab and others) and schedule a folder backup. */
  const run = useCallback(async (fn, ...args) => {
    const result = await fn(...args);
    await reload();
    try { channel.current?.postMessage('changed'); } catch { /* ignore */ }
    clearTimeout(backupTimer.current);
    backupTimer.current = setTimeout(() => { writeFolderBackup().catch(() => {}); }, 20000);
    return result;
  }, [reload]);

  const ledger = useMemo(() => (state.data ? buildLedger(state.data) : null), [state.data]);
  const value = useMemo(() => ({ ...state, ledger, run, reload }), [state, ledger, run, reload]);
  return <DataCtx.Provider value={value}>{children}</DataCtx.Provider>;
}

export function useData() { return useContext(DataCtx); }
