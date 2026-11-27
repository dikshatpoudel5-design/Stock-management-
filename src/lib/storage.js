import { useEffect, useState } from 'react';

/* Same keys as the original plain-JS app, so existing data carries over. */
export const KEYS = { stock: 'kheral_stock_v1', sales: 'kheral_sales_v1', billNo: 'kheral_billno_v1' };

function load(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}

function store(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ }
}

export function storageAvailable() {
  try {
    localStorage.setItem('__ki_test', '1');
    localStorage.removeItem('__ki_test');
    return true;
  } catch {
    return false;
  }
}

/* useState that loads from and saves to localStorage. */
export function useStoredState(key, fallback) {
  const [value, setValue] = useState(() => load(key, fallback));
  useEffect(() => { store(key, value); }, [key, value]);
  return [value, setValue];
}
