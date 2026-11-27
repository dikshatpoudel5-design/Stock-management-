/* Shared helpers for backup status (used by Settings → Data Management and the dashboard alert). */
import { useCallback, useEffect, useState } from 'react';
import { describeBackups, folderStatus, getBackupConfig, getBackupHistory } from '../db/backup.js';
import { BACKUP_EVENT } from '../state/backupScheduler.js';

export function useBackupOverview() {
  const [info, setInfo] = useState(null);
  const refresh = useCallback(async () => {
    const [cfg, history, folder] = await Promise.all([getBackupConfig(), getBackupHistory(), folderStatus().catch(() => ({ state: 'none' }))]);
    setInfo({ cfg, history, folder, ...describeBackups(cfg, history, folder) });
  }, []);
  useEffect(() => {
    refresh().catch(() => {});
    const on = () => { refresh().catch(() => {}); };
    window.addEventListener(BACKUP_EVENT, on);
    return () => window.removeEventListener(BACKUP_EVENT, on);
  }, [refresh]);
  return [info, refresh];
}

export function destinationText(h) {
  if (!h) return '';
  if (h.destination === 'folder') return 'Folder “' + h.folderName + '” — ' + h.fileName;
  if (h.destination === 'download') return 'Downloads — ' + h.fileName;
  if (h.destination === 'browser') return 'Inside this browser only';
  return '—';
}
