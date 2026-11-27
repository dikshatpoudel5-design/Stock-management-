/* Decides whether browser storage is genuinely running out, from navigator.storage.estimate().
 * Not having "persistent storage" is NOT a warning by itself — only real usage vs quota is. */

export const DEFAULT_STORAGE_WARN_PCT = 90;
const MB = 1024 * 1024;

/* estimate: { usage, quota } (bytes) or null when the API is unsupported.
 * Returns { level: 'unknown' | 'ok' | 'warn' | 'critical', pct, usage, quota, free } */
export function storageStatus(estimate, warnPct = DEFAULT_STORAGE_WARN_PCT) {
  const usage = Number(estimate?.usage);
  const quota = Number(estimate?.quota);
  if (!Number.isFinite(usage) || !Number.isFinite(quota) || quota <= 0) return { level: 'unknown', pct: null, usage: null, quota: null, free: null };
  const pct = Math.min(100, (usage / quota) * 100);
  const free = Math.max(0, quota - usage);
  const warnAt = Math.min(99, Math.max(50, Number(warnPct) || DEFAULT_STORAGE_WARN_PCT));
  const criticalAt = Math.max(97, warnAt);
  let level = 'ok';
  if (pct >= criticalAt || free < 25 * MB) level = 'critical';
  else if (pct >= warnAt || free < 100 * MB) level = 'warn';
  return { level, pct, usage, quota, free };
}

export function formatBytes(n) {
  if (n == null || !Number.isFinite(n)) return '—';
  if (n < 1024) return n + ' B';
  if (n < MB) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1024 * MB) return (n / MB).toFixed(1) + ' MB';
  return (n / (1024 * MB)).toFixed(2) + ' GB';
}

/* Reads the browser's estimate; null if unsupported or blocked. */
export async function readStorage() {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return { estimate: null, persisted: null, supported: false };
    const estimate = await navigator.storage.estimate();
    let persisted = null;
    try { persisted = navigator.storage.persisted ? await navigator.storage.persisted() : null; } catch { persisted = null; }
    return { estimate, persisted, supported: true };
  } catch {
    return { estimate: null, persisted: null, supported: false };
  }
}
