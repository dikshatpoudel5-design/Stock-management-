import { useCallback, useEffect, useRef, useState } from 'react';
import { Field, useConfirm, Loading } from '../components/ui.jsx';
import { DownloadIcon, UploadIcon } from '../components/icons.jsx';
import { useData } from '../state/data.jsx';
import { useSession } from '../state/session.js';
import { useToast } from '../state/toast.jsx';
import {
  chooseBackupFolder, createSnapshot, downloadText, folderBackupSupported, forgetBackupFolder, getSnapshotBackup, listFolderBackups,
  listSnapshots, readFolderBackup, restoreBackup, runBackup, SCHEDULES, setBackupConfig, validateBackup
} from '../db/backup.js';
import { requestPersistence } from '../db/idb.js';
import { formatBytes, readStorage, storageStatus } from '../lib/storageStatus.js';
import { destinationText, useBackupOverview } from '../components/BackupStatus.jsx';
import { BACKUP_EVENT } from '../state/backupScheduler.js';
import { createCustomer, createProduct } from '../db/services.js';
import { stockIntegrity } from '../lib/ledger.js';
import { csvObjects, toCSV } from '../lib/csv.js';
import { fmtDateTime, METHOD_SHORT, todayKey, uid } from '../lib/utils.js';

function exportsFor(data, ledger, can) {
  const list = [
    ['Products', 'products', data.products, [
      ['SKU', (p) => p.sku], ['Size', (p) => p.size], ['Brand', (p) => p.brand], ['Name', (p) => p.name], ['Category', (p) => p.category],
      ['Vehicle type', (p) => p.vehicleType], ['Rack', (p) => p.rack], ['Quantity', (p) => p.qty], ['Min stock', (p) => p.minStock],
      ...(can('products.viewCost') ? [['Purchase price', (p) => p.costPrice]] : []), ['Selling price', (p) => p.sellingPrice],
      ['Warranty', (p) => p.warranty], ['Archived', (p) => (p.archived ? 'yes' : '')], ['Date added', (p) => p.createdAt]]],
    ['Stock movements', 'stock-movements', data.stockMovements, [
      ['When', (m) => m.at], ['SKU', (m) => data.products.find((p) => p.id === m.productId)?.sku], ['Type', (m) => m.type], ['Change', (m) => m.qtyChange],
      ['Qty after', (m) => m.qtyAfter], ['Reference', (m) => m.refNo], ['Note', (m) => m.note], ['User', (m) => m.userName]]],
    ['Customers', 'customers', data.customers, [
      ['Name', (c) => c.name], ['Phone', (c) => c.phone], ['Address', (c) => c.address], ['Vehicle', (c) => c.vehicle],
      ['Balance due', (c) => ledger.customerTotals.get(c.id)?.due || 0], ['Notes', (c) => c.notes]]],
    ['Suppliers', 'suppliers', data.suppliers, [
      ['Name', (s) => s.name], ['Contact', (s) => s.contactPerson], ['Phone', (s) => s.phone], ['Address', (s) => s.address], ['PAN', (s) => s.pan],
      ['VAT registered', (s) => (s.vatRegistered ? 'yes' : '')], ['We owe', (s) => ledger.supplierTotals.get(s.id)?.due || 0]]],
    ['Invoices (sales)', 'invoices', data.sales, [
      ['Invoice', (s) => s.invoiceNo], ['Date', (s) => s.date], ['Customer', (s) => s.customerName], ['Phone', (s) => s.customerPhone],
      ['Subtotal', (s) => s.subtotal], ['Discount', (s) => s.discount], ['Total', (s) => s.total], ['Returned', (s) => ledger.saleViews.get(s.id).returned],
      ['Paid', (s) => ledger.saleViews.get(s.id).paid], ['Balance', (s) => ledger.saleViews.get(s.id).due], ['Status', (s) => ledger.saleViews.get(s.id).status], ['By', (s) => s.createdByName]]],
    ['Invoice lines', 'invoice-lines', data.sales.flatMap((s) => s.items.map((i) => ({ ...i, s }))), [
      ['Invoice', (i) => i.s.invoiceNo], ['Date', (i) => i.s.date], ['SKU', (i) => i.sku], ['Item', (i) => i.name], ['Qty', (i) => i.qty], ['Rate', (i) => i.unitPrice],
      ...(can('products.viewCost') ? [['Unit cost', (i) => i.unitCost]] : []), ['Invoice status', (i) => i.s.status]]],
    ['Payments', 'payments', data.payments, [
      ['Receipt', (p) => p.receiptNo], ['Date', (p) => p.at], ['Direction', (p) => p.direction], ['For', (p) => p.refType], ['Bill', (p) => p.refNo],
      ['Party', (p) => p.partyName], ['Method', (p) => METHOD_SHORT[p.method]], ['Amount', (p) => p.amount], ['Reference', (p) => p.reference],
      ['Note', (p) => p.note], ['Voided', (p) => (p.voided ? 'yes: ' + p.voidReason : '')], ['By', (p) => p.createdByName]]],
    ['Purchases', 'purchases', data.purchases, [
      ['Purchase', (p) => p.purchaseNo], ['Date', (p) => p.date], ['Supplier', (p) => p.supplierName], ['Supplier bill', (p) => p.supplierInvoiceNo],
      ['Total', (p) => p.total], ['Paid', (p) => ledger.purchaseViews.get(p.id).paid], ['Balance', (p) => ledger.purchaseViews.get(p.id).due], ['Status', (p) => p.status]]],
    ['Returns', 'returns', data.returns, [
      ['Return', (r) => r.returnNo], ['Kind', (r) => r.kind], ['Date', (r) => r.date], ['Bill', (r) => r.refNo], ['Party', (r) => r.partyName],
      ['Items', (r) => r.items.map((i) => i.name + ' x' + i.qty).join('; ')], ['Amount', (r) => r.amount], ['Restocked', (r) => (r.restock ? 'yes' : '')], ['Reason', (r) => r.reason]]],
    ['Expenses', 'expenses', data.expenses, [
      ['No.', (e) => e.expenseNo], ['Date', (e) => e.date], ['Category', (e) => e.category], ['Amount', (e) => e.amount], ['Method', (e) => METHOD_SHORT[e.method]],
      ['Paid to', (e) => e.paidTo], ['Note', (e) => e.note], ['Voided', (e) => (e.voided ? 'yes: ' + e.voidReason : '')]]]
  ];
  return list.filter(([, key]) => {
    if (key === 'expenses') return can('expenses.view');
    if (key === 'purchases' || key === 'suppliers') return can('purchases.view');
    return true;
  });
}

function HealthCheck() {
  const { data } = useData();
  const [res, setRes] = useState(null);
  function run() {
    const stock = stockIntegrity(data.products, data.stockMovements);
    const saleIds = new Set(data.sales.map((s) => s.id));
    const purIds = new Set(data.purchases.map((p) => p.id));
    const orphanPays = data.payments.filter((p) => (p.refType === 'sale' && !saleIds.has(p.refId)) || (p.refType === 'purchase' && !purIds.has(p.refId)));
    const dupInv = data.sales.length - new Set(data.sales.map((s) => s.invoiceNo)).size;
    const dupSku = data.products.length - new Set(data.products.map((p) => p.sku.toLowerCase())).size;
    setRes({ stock, orphanPays: orphanPays.length, dupInv, dupSku, at: new Date().toISOString() });
  }
  const ok = res && !res.stock.length && !res.orphanPays && !res.dupInv && !res.dupSku;
  return (
    <div className="card pad stack-sm">
      <h2 className="h sub-title">Data health check</h2>
      <p className="muted sm">Recalculates every product’s quantity from its stock-movement history and looks for duplicate numbers or broken links.</p>
      <div><button type="button" className="btn btn-ghost" onClick={run}>Run check</button></div>
      {res && (ok ? <p className="ok-msg">All good: {data.products.length} products match their history, no duplicate invoice numbers or SKUs, all payments linked.</p> : (
        <div className="err-msg stack-xs">
          {res.stock.map((s) => <div key={s.id + (s.negative ? 'n' : '')}>{s.label}: recorded {s.recorded}, history says {s.fromHistory}{s.negative ? ' (negative stock)' : ''}</div>)}
          {res.orphanPays > 0 && <div>{res.orphanPays} payment(s) point to a missing bill.</div>}
          {res.dupInv > 0 && <div>{res.dupInv} duplicate invoice number(s).</div>}
          {res.dupSku > 0 && <div>{res.dupSku} duplicate SKU(s).</div>}
        </div>
      ))}
    </div>
  );
}

function CsvImport() {
  const { run } = useData();
  const { user, can } = useSession();
  const toast = useToast();
  const [kind, setKind] = useState('products');
  const [rows, setRows] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const file = useRef(null);

  async function pick(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 5e6) return toast.error('CSV file is too large (max 5 MB).');
    const objs = csvObjects(await f.text());
    if (!objs.length) return toast.error('No rows found in the CSV.');
    setRows(objs);
    setResult(null);
  }

  async function doImport() {
    setBusy(true);
    try {
      await createSnapshot('Before CSV import of ' + kind);
      const out = { ok: 0, failed: [] };
      for (const r of rows) {
        try {
          if (kind === 'products') {
            await run(createProduct, user, {
              sku: r.sku, size: r.size || r.tyresize, brand: r.brand, name: r.name || r.productname, category: r.category || 'Tyre',
              vehicleType: r.vehicletype, rack: r.rack, costPrice: r.purchaseprice || r.costprice || 0, sellingPrice: r.sellingprice || 0,
              minStock: r.minstock || r.minimumstock || 0, openingQty: r.quantity || r.qty || r.stock || 0, warranty: r.warranty, submitId: uid()
            });
          } else {
            await run(createCustomer, user, { name: r.name, phone: r.phone, address: r.address, vehicle: r.vehicle, notes: r.notes, submitId: uid() });
          }
          out.ok++;
        } catch (err) {
          out.failed.push('Row ' + r._row + ': ' + err.message);
        }
      }
      setResult(out);
      setRows(null);
      toast[out.failed.length ? 'info' : 'ok']('Imported ' + out.ok + ' row(s)' + (out.failed.length ? ', ' + out.failed.length + ' skipped' : '') + '.');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  const allowed = kind === 'products' ? can('products.edit') : can('customers.edit');
  return (
    <div className="card pad stack-sm">
      <h2 className="h sub-title">Import from CSV</h2>
      <p className="muted sm">Adds new records only — existing data is never overwritten. Duplicates (same SKU, same product, or same phone) are skipped with a reason. A snapshot is taken first, so the whole import can be undone.</p>
      <div className="row">
        <select className="input input-date" aria-label="What to import" value={kind} onChange={(e) => { setKind(e.target.value); setRows(null); setResult(null); }}>
          <option value="products">Products</option>
          <option value="customers">Customers</option>
        </select>
        <button type="button" className="btn btn-ghost" disabled={!allowed} onClick={() => file.current?.click()}><UploadIcon />Choose CSV file</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => downloadText(kind + '-template.csv', kind === 'products'
          ? toCSV([], [['SKU'], ['Size'], ['Brand'], ['Name'], ['Category'], ['Vehicle type'], ['Rack'], ['Purchase price'], ['Selling price'], ['Min stock'], ['Quantity'], ['Warranty']].map(([h]) => [h, () => '']))
          : toCSV([], [['Name'], ['Phone'], ['Address'], ['Vehicle'], ['Notes']].map(([h]) => [h, () => ''])), 'text/csv')}>Download template</button>
        <input ref={file} type="file" accept=".csv,text/csv" hidden onChange={pick} />
      </div>
      {rows && (
        <div className="stack-sm">
          <p className="readout">{rows.length} row(s) read. Columns: {Object.keys(rows[0]).filter((k) => k !== '_row').join(', ')}</p>
          <div className="row"><button type="button" className="btn btn-amber" disabled={busy} onClick={doImport}>{busy ? 'Importing…' : 'Import ' + rows.length + ' row(s)'}</button><button type="button" className="btn btn-ghost" onClick={() => setRows(null)}>Cancel</button></div>
        </div>
      )}
      {result?.failed.length > 0 && <div className="err-msg stack-xs">{result.failed.slice(0, 50).map((f) => <div key={f}>{f}</div>)}</div>}
    </div>
  );
}

function StorageCard() {
  const { data } = useData();
  const toast = useToast();
  const [s, setS] = useState(null);
  const load = useCallback(() => readStorage().then(setS), []);
  useEffect(() => { load(); }, [load]);
  if (!s) return <div className="card pad"><Loading text="Checking storage…" /></div>;
  const st = storageStatus(s.estimate, data.settings.storageWarnPct);
  async function ask() {
    const r = await requestPersistence();
    await load();
    if (r.persisted) toast.ok('Permanent storage granted.');
    else if (!r.supported) toast.info('This browser does not support permanent storage requests.');
    else toast.info('The browser declined for now. Installing the app (install icon in the address bar) or bookmarking the page usually lets Chrome / Edge grant it.', 12000);
  }
  return (
    <div className="card pad stack-sm">
      <h2 className="h sub-title">Browser storage</h2>
      {st.level === 'unknown' ? (
        <p className="muted">This browser does not report storage usage, so the app cannot warn you before it fills up. Keep regular backup files.</p>
      ) : (
        <>
          <div className="meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(st.pct)} aria-label="Storage used">
            <span className={'meter-fill meter-' + st.level} style={{ width: Math.max(1, st.pct) + '%' }} />
          </div>
          <p>Using <strong>{formatBytes(st.usage)}</strong> of <strong>{formatBytes(st.quota)}</strong> available to this site ({st.pct < 0.1 ? '<0.1' : st.pct.toFixed(1)}%). {st.level === 'ok' ? <span className="ok-text">Healthy.</span> : st.level === 'warn' ? <span className="warn-text">Running low.</span> : <span className="due-text">Critically low — back up now.</span>}</p>
          <p className="muted sm">You are warned on the dashboard when usage reaches {data.settings.storageWarnPct}% (change it in Settings) or less than 100 MB is left.</p>
        </>
      )}
      <p className="sm">Permanent storage: {s.persisted == null ? 'not supported by this browser' : s.persisted ? <span className="ok-text">granted — the browser will not clear this data on its own when the disk is nearly full</span> : 'not granted yet (the browser may clear site data only under severe disk pressure)'}
        {s.persisted === false && <> <button type="button" className="btn btn-ghost btn-xs" onClick={ask}>Request permanent storage</button></>}</p>
    </div>
  );
}

function BackupSettings({ info, refresh, onBackup, busy }) {
  const { user } = useSession();
  const toast = useToast();
  const [schedule, setSchedule] = useState(info.cfg.schedule);
  const [keep, setKeep] = useState(String(info.cfg.keep));
  const supported = folderBackupSupported();
  const dirty = schedule !== info.cfg.schedule || keep !== String(info.cfg.keep);

  async function save() {
    try {
      await setBackupConfig(user, { schedule, keep: Number(keep) });
      toast.ok('Backup settings saved: ' + SCHEDULES[schedule] + (Number(keep) ? ', keeping the latest ' + keep + ' files.' : ', keeping all files.'));
      await refresh();
    } catch (e) { toast.error(e.message); }
  }
  async function pickFolder() {
    try {
      const name = await chooseBackupFolder();
      toast.ok('Backup folder set to “' + name + '”. Saving the first backup there now…');
      await refresh();
      await onBackup();
    } catch (e) { if (e?.name !== 'AbortError') toast.error('Could not use that folder: ' + (e.message || e)); }
  }
  async function stopFolder() {
    await forgetBackupFolder();
    toast.info('Stopped using the folder. Files already saved there are kept.');
    await refresh();
  }

  return (
    <div className="card pad stack-sm">
      <h2 className="h sub-title">Automatic backup</h2>
      <div className="form-grid">
        <Field label="Schedule" id="bk-sched" hint="Runs while the app is open in a browser tab.">
          <select id="bk-sched" className="input" value={schedule} onChange={(e) => setSchedule(e.target.value)}>
            {Object.entries(SCHEDULES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Backup files to keep in the folder" id="bk-keep" hint="Older files are removed. 0 = keep every file.">
          <input id="bk-keep" className="input" type="number" min="0" max="365" step="1" value={keep} onChange={(e) => setKeep(e.target.value)} />
        </Field>
      </div>
      <div><button type="button" className="btn" disabled={!dirty} onClick={save}>Save backup settings</button></div>

      <h3 className="label">Backup folder</h3>
      {!supported ? (
        <p className="note">This browser cannot save files to a folder automatically (only Chrome or Edge on a computer can). Scheduled backups are kept inside this browser as snapshots, and <strong>Back up now</strong> downloads a file — download one regularly and copy it to a USB drive or cloud folder.</p>
      ) : info.folder.state === 'none' ? (
        <div className="stack-xs">
          <p className="muted sm">Choose a folder (ideally a USB drive, or a Google Drive / OneDrive folder that syncs to the cloud). Each backup is saved there as a new dated file.</p>
          <div><button type="button" className="btn btn-amber" onClick={pickFolder}>Choose backup folder</button></div>
        </div>
      ) : (
        <div className="stack-xs">
          <p>Folder: <strong>{info.folder.name}</strong> — {info.folder.state === 'granted' ? <span className="ok-text">ready</span> : <span className="warn-text">waiting for your permission</span>}</p>
          {info.folder.state !== 'granted' && <p className="muted sm">Browsers ask again for folder access after they restart. Until you allow it, scheduled backups are kept inside this browser. Press “Allow folder &amp; back up now”, or choose “Allow on every visit” when Chrome offers it.</p>}
          <div className="row"><button type="button" className="btn btn-ghost btn-sm" onClick={pickFolder}>Change folder</button><button type="button" className="btn btn-ghost btn-sm" onClick={stopFolder}>Stop using folder</button></div>
        </div>
      )}
      <div className="row">
        <button type="button" className="btn btn-amber" disabled={busy} onClick={onBackup}><DownloadIcon />{busy ? 'Backing up…' : info.needsPermission ? 'Allow folder & back up now' : 'Back up now'}</button>
        <span className="muted sm">{info.folderReady ? 'Saves a new file in “' + info.folderName + '”.' : 'Downloads a backup file (a one-off copy, not updated later).'}</span>
      </div>
    </div>
  );
}

function BackupHistory({ history }) {
  if (!history.length) return <p className="muted">No backups made on this computer yet.</p>;
  return (
    <div className="tbl-wrap">
      <table className="rtable">
        <thead><tr><th>Date &amp; time</th><th>Type</th><th>Saved to</th><th className="num">Size</th><th>Status</th></tr></thead>
        <tbody>
          {history.slice(0, 30).map((h) => (
            <tr key={h.id}>
              <td data-label="When">{fmtDateTime(h.at)}</td>
              <td data-label="Type">{h.trigger === 'scheduled' ? 'Automatic' : 'Manual'}</td>
              <td data-label="Saved to" className="sm">{destinationText(h) || '—'}{h.note && <div className="muted">{h.note}</div>}</td>
              <td data-label="Size" className="num">{h.size ? formatBytes(h.size) : '—'}</td>
              <td data-label="Status">
                {h.status === 'success' ? <span className="badge badge-ok">Saved</span> : h.status === 'partial' ? <span className="badge badge-warn">Browser only</span> : <span className="badge badge-due">Failed</span>}
                {h.status === 'failed' && <div className="due-text sm">{h.error}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function DataPage() {
  const { data, ledger, reload } = useData();
  const { user, can } = useSession();
  const confirm = useConfirm();
  const toast = useToast();
  const [info, refresh] = useBackupOverview();
  const [snaps, setSnaps] = useState(null);
  const [folderFiles, setFolderFiles] = useState(null);
  const [restoreErr, setRestoreErr] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef(null);

  const loadSnaps = useCallback(async () => setSnaps(await listSnapshots()), []);
  useEffect(() => { loadSnaps().catch((e) => toast.error(e.message)); }, [loadSnaps, toast]);

  async function backupNow() {
    setBusy(true);
    try {
      const e = await runBackup({ trigger: 'manual', interactive: true });
      window.dispatchEvent(new CustomEvent(BACKUP_EVENT, { detail: e }));
      if (e.status === 'success') toast.ok(e.destination === 'folder' ? 'Backup saved: ' + e.fileName + ' (' + formatBytes(e.size) + ').' : 'Backup downloaded: ' + e.fileName + '. Copy it somewhere safe.');
      else toast.error('Backup failed: ' + e.error);
      await refresh();
    } finally { setBusy(false); }
  }

  async function restoreFrom(obj, label) {
    setRestoreErr('');
    let check;
    try { check = validateBackup(obj); } catch (e) { setRestoreErr(e.message); toast.error('Backup not restored — the file failed validation. Your current data is unchanged.'); return; }
    const c = check.counts;
    const ok = await confirm({
      title: 'Restore ' + label + '?', danger: true, confirmText: 'Replace all data', typeToConfirm: 'RESTORE',
      body: (
        <div className="stack-sm">
          <p>This <strong>replaces every record</strong> in this browser with the backup from <strong>{fmtDateTime(obj.exportedAt)}</strong>:</p>
          <p>{c.products} products • {c.stockMovements} stock movements • {c.sales} invoices • {c.payments} payments • {c.purchases} purchases • {c.customers} customers • {c.suppliers} suppliers • {c.expenses} expenses • {c.users} users</p>
          {check.warnings.map((w) => <p key={w} className="warn-msg">{w}</p>)}
          <p className="muted sm">A snapshot of your current data is taken first, so this can be undone. The restore is all-or-nothing: if anything fails, your current data stays exactly as it is. User accounts and passwords also come from the backup.</p>
        </div>
      )
    });
    if (!ok) return;
    setBusy(true);
    try {
      await restoreBackup(user, obj, label);
      await reload();
      toast.ok('Restored ' + label + '.');
    } catch (e) {
      setRestoreErr(e.message);
      toast.error('Restore failed: ' + e.message);
    } finally {
      setBusy(false);
      loadSnaps().catch(() => {});
    }
  }

  async function pickFile(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    let obj;
    try { obj = JSON.parse(await f.text()); } catch {
      setRestoreErr('“' + f.name + '” is not valid JSON — it is damaged or not a backup file.');
      toast.error('Backup not restored — the file is damaged. Your current data is unchanged.');
      return;
    }
    await restoreFrom(obj, 'file ' + f.name);
  }

  async function showFolder() {
    try { setFolderFiles(await listFolderBackups({ interactive: true })); } catch (e) { toast.error(e.message); }
  }

  async function restoreFolderFile(name) {
    try { await restoreFrom(await readFolderBackup(name), 'file ' + name); } catch (e) { setRestoreErr(e.message); toast.error(e.message); }
  }

  async function restoreSnapshot(s) {
    const b = await getSnapshotBackup(s.id);
    if (b.legacyLocalStorage) { toast.info('This snapshot holds the raw data from the previous version; download it to keep a copy.'); return; }
    await restoreFrom(b, 'snapshot of ' + fmtDateTime(s.at));
  }

  const exports = exportsFor(data, ledger, can);
  if (!info) return <Loading />;

  return (
    <section className="stack">
      <div className="stack-xs">
        <h2 className="h sub-title">Data Management · Backup &amp; Restore</h2>
        <p className="muted">Records are stored in this browser on this computer only. Backups protect them if the browser data is cleared or the computer fails.</p>
      </div>

      <div className="two-col">
        <BackupSettings info={info} refresh={refresh} onBackup={backupNow} busy={busy} />
        <div className="stack">
          <div className="card pad stack-sm">
            <h2 className="h sub-title">Status</h2>
            <p>Last successful backup: <strong>{info.lastDurable ? fmtDateTime(info.lastDurable.at) : 'never'}</strong>{info.lastDurable && <span className="muted sm"> — {destinationText(info.lastDurable)}</span>}</p>
            <p>Automatic backup: <strong>{info.mode}</strong></p>
            <p className="note">Automatic backups only run while this app is open in a browser tab — at sign-in, every few minutes when one is due, and when you return to the tab. Nothing can run while the browser is closed. For backups that run without the app open, a server/cloud backup is needed in future (see docs/PRODUCTION-ARCHITECTURE.md).</p>
          </div>
          <StorageCard />
        </div>
      </div>

      <div className="card pad stack-sm">
        <h2 className="h sub-title">Backup history</h2>
        <BackupHistory history={info.history} />
      </div>

      {can('data.restore') && (
        <div className="card pad stack-sm">
          <h2 className="h sub-title">Restore</h2>
          <p className="muted sm">Every file is checked before anything changes: format, checksum (detects damaged or edited files), duplicate records and broken links between records. Invalid files are rejected and your data is left untouched.</p>
          <div className="row">
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => file.current?.click()}><UploadIcon />Restore from a backup file…</button>
            {info.folder.state !== 'none' && <button type="button" className="btn btn-ghost" disabled={busy} onClick={showFolder}>Show backups in folder</button>}
            <input ref={file} type="file" accept=".json,application/json" hidden onChange={pickFile} />
          </div>
          {restoreErr && <pre className="err-msg pre" role="alert">{restoreErr}</pre>}
          {folderFiles && (folderFiles.length === 0 ? <p className="muted">No backup files in the folder yet.</p> : (
            <div className="tbl-wrap">
              <table className="rtable">
                <thead><tr><th>File</th><th>Saved</th><th className="num">Size</th><th><span className="sr">Actions</span></th></tr></thead>
                <tbody>{folderFiles.map((f) => (
                  <tr key={f.name}>
                    <td data-label="File" className="mono">{f.name}</td>
                    <td data-label="Saved">{fmtDateTime(f.modified)}</td>
                    <td data-label="Size" className="num">{formatBytes(f.size)}</td>
                    <td className="actions"><button type="button" className="btn btn-ghost btn-sm btn-del" disabled={busy} onClick={() => restoreFolderFile(f.name)}>Restore</button></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ))}

          <h3 className="label">Snapshots inside this browser (undo)</h3>
          <p className="muted sm">Taken daily, before every restore or import, and when an automatic backup cannot reach the folder (last 14 kept). Lost if browser data is cleared.</p>
          <div className="row"><button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={async () => { await createSnapshot('Manual by ' + user.name); toast.ok('Snapshot saved.'); loadSnaps(); }}>Take snapshot now</button></div>
          {!snaps ? <Loading /> : snaps.length === 0 ? <p className="muted">No snapshots yet.</p> : (
            <div className="tbl-wrap">
              <table className="rtable">
                <thead><tr><th>Taken</th><th>Reason</th><th>Contents</th><th><span className="sr">Actions</span></th></tr></thead>
                <tbody>
                  {snaps.map((s) => (
                    <tr key={s.id}>
                      <td data-label="Taken">{fmtDateTime(s.at)}</td>
                      <td data-label="Reason">{s.reason}</td>
                      <td data-label="Contents" className="sm">{s.counts ? Object.entries(s.counts).filter(([k]) => ['products', 'sales', 'payments', 'customers'].includes(k)).map(([k, v]) => v + ' ' + k).join(', ') : ''}</td>
                      <td className="actions">
                        <button type="button" className="btn btn-ghost btn-sm" onClick={async () => { const b = await getSnapshotBackup(s.id); downloadText('kheral-snapshot-' + s.at.slice(0, 10) + '.json', JSON.stringify(b)); }}>Download</button>
                        <button type="button" className="btn btn-ghost btn-sm btn-del" disabled={busy} onClick={() => restoreSnapshot(s)}>Restore</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="card pad stack-sm">
        <h2 className="h sub-title">Export to CSV (Excel)</h2>
        <div className="row">
          {exports.map(([label, key, rows, cols]) => (
            <button key={key} type="button" className="btn btn-ghost btn-sm" onClick={() => downloadText('kheral-' + key + '-' + todayKey() + '.csv', toCSV(rows, cols), 'text/csv')}>
              <DownloadIcon />{label} ({rows.length})
            </button>
          ))}
        </div>
      </div>

      <CsvImport />
      <HealthCheck />
    </section>
  );
}
