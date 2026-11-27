import { useCallback, useEffect, useRef, useState } from 'react';
import { PageHead, useConfirm, Loading } from '../components/ui.jsx';
import { DownloadIcon, UploadIcon } from '../components/icons.jsx';
import { useData } from '../state/data.jsx';
import { useSession } from '../state/session.js';
import { useToast } from '../state/toast.jsx';
import {
  chooseBackupFolder, createSnapshot, downloadBackup, downloadText, folderBackupSupported, folderStatus, forgetBackupFolder,
  getLocal, getSnapshotBackup, listSnapshots, restoreBackup, validateBackup, writeFolderBackup
} from '../db/backup.js';
import { storageEstimate, requestPersistence } from '../db/idb.js';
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

export default function DataPage() {
  const { data, ledger, reload } = useData();
  const { user, can } = useSession();
  const confirm = useConfirm();
  const toast = useToast();
  const [snaps, setSnaps] = useState(null);
  const [folder, setFolder] = useState(null);
  const [lastDl, setLastDl] = useState(null);
  const [est, setEst] = useState(null);
  const [persist, setPersist] = useState(null);
  const [busy, setBusy] = useState(false);
  const file = useRef(null);

  const refresh = useCallback(async () => {
    setSnaps(await listSnapshots());
    setFolder(await folderStatus().catch(() => ({ state: 'none' })));
    setLastDl(await getLocal('lastDownloadAt'));
    setEst(await storageEstimate());
    setPersist(await requestPersistence());
  }, []);
  useEffect(() => { refresh().catch((e) => toast.error(e.message)); }, [refresh, toast]);

  async function guarded(fn) {
    setBusy(true);
    try { await fn(); } catch (e) { if (e?.name !== 'AbortError') toast.error(e.message || String(e)); } finally { setBusy(false); refresh().catch(() => {}); }
  }

  async function restoreFrom(obj, label) {
    let counts;
    try { counts = validateBackup(obj); } catch (e) { toast.error(e.message); return; }
    const ok = await confirm({
      title: 'Restore ' + label + '?', danger: true, confirmText: 'Replace all data', typeToConfirm: 'RESTORE',
      body: (
        <div className="stack-sm">
          <p>This <strong>replaces every record</strong> in this browser with the backup from <strong>{fmtDateTime(obj.exportedAt)}</strong>: {counts.products} products, {counts.sales} invoices, {counts.payments} payments, {counts.customers} customers, {counts.users} users.</p>
          <p className="muted sm">A snapshot of the current data is taken first, so this can be undone from the snapshot list. User accounts and passwords also come from the backup.</p>
        </div>
      )
    });
    if (!ok) return;
    await guarded(async () => {
      await restoreBackup(user, obj, label);
      await reload();
      toast.ok('Restored ' + label + '.');
    });
  }

  async function pickFile(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    let obj;
    try { obj = JSON.parse(await f.text()); } catch { toast.error('That file is not valid JSON.'); return; }
    await restoreFrom(obj, 'file ' + f.name);
  }

  const exports = exportsFor(data, ledger, can);
  const lastFile = [lastDl, folder?.lastAt].filter(Boolean).sort().pop();

  return (
    <section className="stack">
      <PageHead title="Backup & Data" sub="Your records are stored in this browser’s local database on this computer." />

      <div className="card pad stack-sm">
        <h2 className="h sub-title">Where your data lives</h2>
        <ul className="plain-list">
          <li>Records are saved in this browser (IndexedDB) on <strong>this computer only</strong>. They are <strong>not</strong> synced to other computers or phones.</li>
          <li>Clearing browser data, “reset browser”, uninstalling the browser or a disk failure deletes them — <strong>keep backup files outside the browser</strong>.</li>
          <li>Persistent storage: {persist == null ? '…' : persist.persisted ? <span className="ok-text">granted (the browser will not auto-delete under low disk space)</span> : <span className="warn-text">not granted — back up more often</span>}{est?.usage != null && <> • Using {(est.usage / 1048576).toFixed(1)} MB</>}</li>
          <li>Last backup file saved: <strong>{lastFile ? fmtDateTime(lastFile) : 'never'}</strong></li>
        </ul>
      </div>

      <div className="two-col">
        <div className="card pad stack-sm">
          <h2 className="h sub-title">Backup file</h2>
          <p className="muted sm">A complete copy of all records (includes user accounts and password hashes — keep it private). Copy it to a USB drive or Google Drive.</p>
          <div className="row">
            <button type="button" className="btn btn-amber" disabled={busy} onClick={() => guarded(async () => { const b = await downloadBackup(); toast.ok('Backup downloaded (' + b.counts.sales + ' invoices, ' + b.counts.products + ' products).'); })}><DownloadIcon />Download full backup (.json)</button>
          </div>
          {can('data.restore') && (
            <>
              <h3 className="label">Restore from a backup file</h3>
              <div className="row"><button type="button" className="btn btn-ghost" disabled={busy} onClick={() => file.current?.click()}><UploadIcon />Choose backup file…</button></div>
              <input ref={file} type="file" accept=".json,application/json" hidden onChange={pickFile} />
            </>
          )}
        </div>
        <div className="card pad stack-sm">
          <h2 className="h sub-title">Automatic backup to a folder</h2>
          {!folderBackupSupported() ? <p className="muted sm">Your browser cannot write to folders. Use Chrome or Edge on a computer, or download backup files regularly.</p> : (
            <>
              <p className="muted sm">Writes <code>kheral-backup-YYYY-MM-DD.json</code> to a folder you choose (e.g. a USB drive or a Google Drive / OneDrive folder) after changes and when the app opens.</p>
              {folder?.state === 'none' && <div className="row"><button type="button" className="btn btn-amber" disabled={busy} onClick={() => guarded(async () => { const n = await chooseBackupFolder(); toast.ok('Backups will be saved to “' + n + '”.'); })}>Choose backup folder</button></div>}
              {folder && folder.state !== 'none' && (
                <div className="stack-sm">
                  <p>Folder: <strong>{folder.name}</strong> • {folder.state === 'granted' ? <span className="ok-text">active</span> : <span className="warn-text">paused — browser needs your permission again</span>}<br /><span className="muted sm">Last written: {folder.lastAt ? fmtDateTime(folder.lastAt) : 'never'}</span></p>
                  <div className="row">
                    <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => guarded(async () => { if (await writeFolderBackup({ interactive: true })) toast.ok('Backup written to folder.'); else toast.error('Permission was not granted.'); })}>{folder.state === 'granted' ? 'Back up now' : 'Allow & back up now'}</button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => guarded(forgetBackupFolder)}>Stop using this folder</button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <div className="card pad stack-sm">
        <h2 className="h sub-title">Snapshots (undo)</h2>
        <p className="muted sm">Full copies kept inside this browser: one per day automatically and one before every restore or import (last 14 kept). Use them to undo a mistake. They do not protect against clearing browser data — that is what backup files are for.</p>
        <div className="row"><button type="button" className="btn btn-ghost" disabled={busy} onClick={() => guarded(async () => { await createSnapshot('Manual by ' + user.name); toast.ok('Snapshot saved.'); })}>Take snapshot now</button></div>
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
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => guarded(async () => { const b = await getSnapshotBackup(s.id); downloadText('kheral-snapshot-' + s.at.slice(0, 10) + '.json', JSON.stringify(b, null, 1)); })}>Download</button>
                      {can('data.restore') && <button type="button" className="btn btn-ghost btn-sm btn-del" disabled={busy} onClick={() => guarded(async () => { const b = await getSnapshotBackup(s.id); if (b.legacyLocalStorage) { toast.info('This snapshot is the raw data from the previous version; download it to keep a copy.'); return; } await restoreFrom(b, 'snapshot of ' + fmtDateTime(s.at)); })}>Restore</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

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
