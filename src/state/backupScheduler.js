/* Runs the scheduled (daily / weekly) backup while the app is open in a tab:
 * shortly after sign-in, every 5 minutes, and whenever the tab becomes visible again.
 * Nothing can run while the browser or tab is closed. */
import { useEffect } from 'react';
import { runScheduledBackupIfDue } from '../db/backup.js';

export const BACKUP_EVENT = 'kheral-backup';
const CHECK_EVERY_MS = 5 * 60 * 1000;

export function useBackupScheduler(toast) {
  useEffect(() => {
    let busy = false;
    let stopped = false;
    async function tick() {
      if (busy || stopped) return;
      busy = true;
      try {
        const e = await runScheduledBackupIfDue();
        if (e && !stopped) {
          window.dispatchEvent(new CustomEvent(BACKUP_EVENT, { detail: e }));
          // Routine results are shown in Settings → Data Management, not as pop-ups. Only failures interrupt.
          if (e.status === 'failed') toast.error('Automatic backup failed. Open Settings → Data Management for details.');
        }
      } catch {
        if (!stopped) toast.error('Automatic backup failed. Open Settings → Data Management for details.');
      } finally {
        busy = false;
      }
    }
    const first = setTimeout(tick, 2500);
    const timer = setInterval(tick, CHECK_EVERY_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [toast]);
}
