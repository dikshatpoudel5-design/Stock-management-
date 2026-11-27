import { useEffect, useMemo, useState } from 'react';
import { PageHead, Stat } from '../components/ui.jsx';
import { AlertIcon } from '../components/icons.jsx';
import { useData } from '../state/data.jsx';
import { useSession } from '../state/session.js';
import { buildReport, monthlySales } from '../lib/ledger.js';
import { daysBetween, dayKey, fmtDateTime, fmtMonthKey, METHOD_SHORT, money, plural, productLabel, sumBy, todayKey } from '../lib/utils.js';
import { stockState, MOVE_LABEL } from './Products.jsx';
import BackupStatus from '../components/BackupStatus.jsx';
import { formatBytes, readStorage, storageStatus } from '../lib/storageStatus.js';
import { requestPersistence } from '../db/idb.js';
import { useToast } from '../state/toast.jsx';

/* Single-series monthly bar chart (validated colour, hover tooltip, screen-reader table). */
function MonthlyChart({ series }) {
  const [hover, setHover] = useState(null);
  const W = 720, H = 220, padL = 56, padB = 28, padT = 12;
  const max = Math.max(1, ...series.map((s) => s.value));
  const nice = (() => { const p = Math.pow(10, Math.floor(Math.log10(max))); return Math.ceil(max / p) * p; })();
  const bw = (W - padL) / series.length;
  const y = (v) => padT + (H - padB - padT) * (1 - Math.max(0, v) / nice);
  const ticks = [0, 0.5, 1].map((f) => f * nice);
  const short = (v) => (v >= 1e7 ? (v / 1e7).toFixed(1) + ' Cr' : v >= 1e5 ? (v / 1e5).toFixed(1) + ' L' : v >= 1e3 ? Math.round(v / 1e3) + 'k' : String(Math.round(v)));
  return (
    <div className="chart">
      <svg viewBox={'0 0 ' + W + ' ' + H} role="img" aria-label="Net sales per month, last 12 months" onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W} y1={y(t)} y2={y(t)} className="chart-grid" />
            <text x={padL - 8} y={y(t) + 4} textAnchor="end" className="chart-axis">{short(t)}</text>
          </g>
        ))}
        {series.map((s, i) => {
          const x = padL + i * bw + 2;
          const w = Math.max(4, bw - 6);
          const top = y(s.value);
          const h = Math.max(0, H - padB - top);
          return (
            <g key={s.key} onMouseEnter={() => setHover(i)}>
              <rect x={padL + i * bw} y={padT} width={bw} height={H - padB - padT} fill="transparent" />
              {h > 0 && <path className="chart-bar" d={`M${x},${H - padB} V${top + Math.min(4, h)} Q${x},${top} ${x + Math.min(4, w / 2)},${top} H${x + w - Math.min(4, w / 2)} Q${x + w},${top} ${x + w},${top + Math.min(4, h)} V${H - padB} Z`} opacity={hover == null || hover === i ? 1 : 0.55} />}
              <text x={x + w / 2} y={H - 8} textAnchor="middle" className="chart-axis">{fmtMonthKey(s.key).split(' ')[0]}</text>
            </g>
          );
        })}
        <line x1={padL} x2={W} y1={H - padB} y2={H - padB} className="chart-base" />
      </svg>
      {hover != null && (
        <div className="chart-tip" style={{ left: ((padL + (hover + 0.5) * bw) / W) * 100 + '%' }}>
          <strong>{fmtMonthKey(series[hover].key)}</strong><br />{money(series[hover].value)}
        </div>
      )}
      <table className="sr">
        <caption>Net sales per month</caption>
        <tbody>{series.map((s) => <tr key={s.key}><th>{fmtMonthKey(s.key)}</th><td>{money(s.value)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

export default function Dashboard() {
  const { data, ledger, init } = useData();
  const { user, can } = useSession();
  const [storage, setStorage] = useState(null);
  const [hideImport, setHideImport] = useState(() => { try { return !!sessionStorage.getItem('kheral_hide_import'); } catch { return false; } });
  const toast = useToast();
  const today = todayKey();
  const fin = can('dashboard.finance');
  const r = useMemo(() => buildReport(data, ledger, today, today), [data, ledger, today]);
  const month = useMemo(() => buildReport(data, ledger, today.slice(0, 8) + '01', today), [data, ledger, today]);
  const series = useMemo(() => monthlySales(data.sales, data.returns, today.slice(0, 7), 12), [data.sales, data.returns, today]);

  // Real storage usage vs quota — warn only when it is genuinely running out.
  useEffect(() => {
    let alive = true;
    readStorage().then((s) => alive && setStorage(s));
    return () => { alive = false; };
  }, [data]);
  const store = storage ? storageStatus(storage.estimate, data.settings.storageWarnPct) : null;

  async function askPersist() {
    const res = await requestPersistence();
    setStorage(await readStorage());
    if (res.persisted) toast.ok('The browser will now keep this data even when the disk is nearly full.');
    else toast.info('The browser declined. In Chrome or Edge, install the app (install icon in the address bar) or bookmark this page, then try again.', 12000);
  }

  function hideImportMsg() {
    try { sessionStorage.setItem('kheral_hide_import', '1'); } catch { /* ignore */ }
    setHideImport(true);
  }

  const active = data.products.filter((p) => !p.archived);
  const low = active.filter((p) => p.qty > 0 && p.qty <= p.minStock);
  const out = active.filter((p) => p.qty <= 0);
  const noPrice = active.filter((p) => !p.sellingPrice);
  const overdue = data.customers.map((c) => ({ c, t: ledger.customerTotals.get(c.id) })).filter(({ t }) => t?.due > 0 && t.oldestDue && daysBetween(dayKey(t.oldestDue), today) > 30);
  const refundsOwed = [...ledger.saleViews.values()].filter((v) => v.refundDue > 0);

  const alerts = [];
  if (user.defaultPassword) alerts.push(['warn', <>You are using the original shared password. <a href="#/settings">Change it now</a>.</>]);
  if (init?.migrated && !hideImport) alerts.push(['info', <>{init.migrated}. <button type="button" className="alert-btn" onClick={hideImportMsg}>OK, hide</button></>]);
  if (store && (store.level === 'warn' || store.level === 'critical')) {
    alerts.push([store.level === 'critical' ? 'bad' : 'warn', <>
      Browser storage is {store.level === 'critical' ? 'almost completely' : ''} {Math.round(store.pct)}% full ({formatBytes(store.usage)} of {formatBytes(store.quota)}; {formatBytes(store.free)} left). New records may fail to save. Back up now and free up disk space.{' '}
      {storage.persisted === false && <button type="button" className="alert-btn" onClick={askPersist}>Request permanent storage</button>}
      <a className="alert-btn" href="#/data">Storage details</a>
    </>]);
  }
  if (out.length) alerts.push(['bad', <><a href="#/products">{out.length} product(s) out of stock</a>: {out.slice(0, 4).map(productLabel).join(', ')}{out.length > 4 ? '…' : ''}</>]);
  if (low.length) alerts.push(['warn', <><a href="#/products">{low.length} product(s) low on stock</a>: {low.slice(0, 4).map((p) => productLabel(p) + ' (' + p.qty + ')').join(', ')}{low.length > 4 ? '…' : ''}</>]);
  if (can('customers.view') && overdue.length) alerts.push(['warn', <><a href="#/customers">{overdue.length} customer(s)</a> have dues older than 30 days ({money(sumBy(overdue, (o) => o.t.due))}).</>]);
  if (can('payments.view') && refundsOwed.length) alerts.push(['info', refundsOwed.length + ' invoice(s) have a refund due to the customer (' + money(sumBy(refundsOwed, (v) => v.refundDue)) + ').']);
  if (can('products.edit') && noPrice.length) alerts.push(['info', <>{plural(noPrice.length, 'product')} {noPrice.length === 1 ? 'has' : 'have'} no selling price: {noPrice.slice(0, 3).map(productLabel).join(', ')}{noPrice.length > 3 ? '…' : ''}. <a className="alert-btn" href="#/products?filter=noprice">Set prices</a></>]);

  const recent = [
    ...(can('sales.view') ? data.sales.slice(0, 8).map((s) => ({ at: s.date, href: '#/sales/' + s.id, text: s.invoiceNo + ' • ' + s.customerName, amt: money(s.total), status: ledger.saleViews.get(s.id).status })) : []),
    ...(can('payments.view') ? data.payments.slice(0, 8).map((p) => ({ at: p.at, href: '#/' + (p.refType === 'sale' ? 'sales' : 'purchases') + '/' + p.refId, text: p.receiptNo + ' • ' + (p.direction === 'in' ? 'Received ' : 'Paid ') + METHOD_SHORT[p.method] + ' • ' + p.partyName, amt: (p.direction === 'in' ? '+' : '−') + money(p.amount) })) : []),
    ...(can('purchases.view') ? data.purchases.slice(0, 5).map((p) => ({ at: p.date, href: '#/purchases/' + p.id, text: p.purchaseNo + ' • ' + p.supplierName, amt: money(p.total) })) : [])
  ].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 10);

  return (
    <section className="stack">
      <PageHead title={'Namaste, ' + user.name.split(' ')[0]} sub={'Today is ' + new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Kathmandu', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + ' (Nepal time). All figures come from saved records.'}>
        {can('sales.create') && <a className="btn btn-amber" href="#/sales/new">New sale</a>}
        {can('purchases.create') && <a className="btn btn-ghost" href="#/purchases/new">New purchase</a>}
      </PageHead>

      {alerts.length > 0 && (
        <div className="alerts">
          {alerts.map(([k, t], i) => <div key={i} className={'alert alert-' + k}><AlertIcon /><span>{t}</span></div>)}
        </div>
      )}

      {can('data.export') && <BackupStatus />}

      <div className="stats4">
        <Stat k="Products" v={active.length} n={sumBy(active, (p) => Math.max(0, p.qty)) + ' units in stock'} href="#/products" />
        <Stat cls="stat-warn" k="Low / out of stock" v={low.length + ' / ' + out.length} href="#/products" />
        {can('sales.view') && <Stat cls="stat-all" k="Today’s sales" v={money(r.revenue)} n={plural(r.invoices, 'invoice')} href="#/sales" />}
        {can('payments.view') && <Stat cls="stat-cash" k="Today’s collections" v={money(r.collections.total - r.refunds.total)} n={'Cash ' + money(r.collections.cash - r.refunds.cash) + ' • QR ' + money(r.collections.qr - r.refunds.qr) + ' • Bank ' + money(r.collections.bank - r.refunds.bank) + (r.refunds.total ? ' (after refunds)' : '')} href="#/payments" />}
        {can('customers.view') && <Stat cls="stat-due" k="Customer credit outstanding" v={money(r.customerCredit)} href="#/customers" />}
        {can('suppliers.view') && <Stat cls="stat-due" k="Supplier dues" v={money(r.supplierDues)} href="#/suppliers" />}
        {fin && <Stat cls="stat-online" k="This month: sales / gross profit" v={money(month.revenue)} n={'Gross profit ' + money(month.grossProfit) + ' • Net ' + money(month.netProfit)} href="#/reports" />}
        {can('products.viewCost') && <Stat k="Inventory value (cost)" v={money(r.inventoryCost)} />}
      </div>

      {can('sales.view') && (
        <div className="card pad stack-sm">
          <h2 className="h sub-title">Net sales — last 12 months</h2>
          {series.some((s) => s.value) ? <MonthlyChart series={series} /> : <p className="muted">No sales recorded in the last 12 months.</p>}
        </div>
      )}

      <div className="two-col">
        <div className="card pad stack-sm">
          <h2 className="h sub-title">Recent transactions</h2>
          {recent.length === 0 ? <p className="muted">Nothing yet.</p> : (
            <ul className="feed">
              {recent.map((x, i) => (
                <li key={i}><a href={x.href}>{x.text}</a><span className="muted sm">{fmtDateTime(x.at)}</span><strong className="num">{x.amt}</strong></li>
              ))}
            </ul>
          )}
        </div>
        <div className="card pad stack-sm">
          <h2 className="h sub-title">Recent stock movements</h2>
          {data.stockMovements.length === 0 ? <p className="muted">Nothing yet.</p> : (
            <ul className="feed">
              {data.stockMovements.slice(0, 10).map((m) => {
                const p = data.products.find((x) => x.id === m.productId);
                return (
                  <li key={m.id}>
                    <a href={'#/products/' + m.productId}>{p ? productLabel(p) : '—'}</a>
                    <span className="muted sm">{MOVE_LABEL[m.type]} • {fmtDateTime(m.at)} • {m.userName}</span>
                    <strong className={'num ' + (m.qtyChange > 0 ? 'ok-text' : 'due-text')}>{m.qtyChange > 0 ? '+' : ''}{m.qtyChange}</strong>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
      {low.length + out.length > 0 && (
        <div className="card pad stack-sm">
          <h2 className="h sub-title">Reorder list</h2>
          <div className="chips">{[...out, ...low].slice(0, 30).map((p) => { const [l, c] = stockState(p); return <a key={p.id} href={'#/products/' + p.id} className={'badge ' + c}>{productLabel(p)} • {p.qty} ({l})</a>; })}</div>
        </div>
      )}
    </section>
  );
}
