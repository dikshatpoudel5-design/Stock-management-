/* Compact backup health card (dashboard) — status, not a nag. */
import { useCallback, useEffect, useState } from 'react';
import { describeBackups, folderStatus, getBackupConfig, getBackupHistory, runBackup } from '../db/backup.js';
import { BACKUP_EVENT } from '../state/backupScheduler.js';
import { useToast } from '../state/toast.jsx';
import { fmtDateTime } from '../lib/utils.js';
import { formatBytes } from '../lib/storageStatus.js';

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

export default function BackupStatus() {
  const [info, refresh] = useBackupOverview();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function backupNow() {
    setBusy(true);
    try {
      const e = await runBackup({ trigger: 'manual', interactive: true });
      if (e.status === 'success') toast.ok(e.destination === 'folder' ? 'Backup saved to folder: ' + e.fileName : 'Backup downloaded: ' + e.fileName + '. Copy it to a USB drive or cloud folder.');
      else toast.error('Backup failed: ' + e.error);
      window.dispatchEvent(new CustomEvent(BACKUP_EVENT, { detail: e }));
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  if (!info) return null;
  const last = info.lastDurable;
  const failed = info.lastAttempt?.status === 'failed' ? info.lastAttempt : null;
  return (
    <div className={'card pad backup-card backup-' + info.level}>
      <div className="backup-main">
        <div className="stack-xs">
          <div className="k">Backup</div>
          <div className="backup-line">
            <span className={'dot dot-' + info.level} aria-hidden="true" />
            <strong>{last ? 'Last backup ' + fmtDateTime(last.at) : 'No backup file saved yet'}</strong>
            {last && <span className="muted sm">({formatBytes(last.size)})</span>}
          </div>
          {last && <div className="muted sm">{destinationText(last)}</div>}
          <div className="sm">Automatic backup: <strong>{info.mode}</strong></div>
          {failed && <div className="sm due-text">Last attempt failed {fmtDateTime(failed.at)}: {failed.error}</div>}
          {!failed && info.level === 'warn' && <div className="sm warn-text">{last ? 'Your last backup file is older than your schedule allows.' : 'Save a backup file so your records survive if this browser’s data is cleared.'}</div>}
        </div>
        <div className="row">
          <button type="button" className="btn btn-amber btn-sm" disabled={busy} onClick={backupNow}>{busy ? 'Backing up…' : info.needsPermission ? 'Allow folder & back up now' : 'Back up now'}</button>
          <a className="btn btn-ghost btn-sm" href="#/data">Settings, history &amp; restore</a>
        </div>
      </div>
    </div>
  );
}
