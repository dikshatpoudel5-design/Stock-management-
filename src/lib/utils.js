/* Pure helpers and derived-data functions shared across views. */

export function num(v) { const x = parseFloat(v); return Number.isFinite(x) ? x : 0; }
export function pct(v) { return Math.min(100, Math.max(0, num(v))); }

export function money(v) {
  const r = Math.round((Number(v) || 0) * 100) / 100;
  return 'NPR ' + r.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

export function fmt(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
}

export function nowLocal() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export function norm(v) { return String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase(); }
export function clean(v) { return String(v ?? '').trim().replace(/\s+/g, ' '); }
export function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
export function tyreLabel(t) { return t.size + (t.brand ? ' ' + t.brand : ''); }
export function itemsText(sale) { return (sale.items || []).map((i) => i.name + ' × ' + i.qty).join(', '); }
export function bills(n) { return n + (n === 1 ? ' bill' : ' bills'); }
export function sum(arr) { return arr.reduce((a, x) => a + (Number(x.total) || 0), 0); }
export function tokensOf(q) { return norm(q).split(' ').filter(Boolean); }

export function uniq(arr) {
  const seen = new Set();
  const out = [];
  for (const v of arr) {
    const k = norm(v);
    if (v && !seen.has(k)) { seen.add(k); out.push(v); }
  }
  return out;
}

export function segCls(on, extra) {
  return 'seg-btn' + (extra ? ' ' + extra : '') + (on ? ' seg-on' : '');
}

export function sortStock(stock) {
  return stock.slice().sort((a, b) =>
    String(a.size).localeCompare(String(b.size), undefined, { numeric: true }) ||
    String(a.brand || '').localeCompare(String(b.brand || '')) ||
    String(a.rack).localeCompare(String(b.rack), undefined, { numeric: true })
  );
}

export function totals(sales) {
  return {
    cash: sales.filter((x) => x.status === 'paid' && x.method === 'cash'),
    online: sales.filter((x) => x.status === 'paid' && x.method === 'online'),
    due: sales.filter((x) => x.status === 'due')
  };
}

export function ledgerOf(due) {
  const groups = {};
  const order = [];
  for (const x of due) {
    const k = norm(x.customer);
    if (!groups[k]) { groups[k] = { customer: x.customer, list: [] }; order.push(k); }
    groups[k].list.push(x);
  }
  const ledger = order.map((k) => {
    const g = groups[k];
    return {
      key: k,
      customer: g.customer,
      count: g.list.length,
      ids: g.list.map((x) => x.id),
      billsText: bills(g.list.length) + ' unpaid',
      total: money(sum(g.list)),
      totalN: sum(g.list),
      items: g.list.map((x) => x.billNo + ': ' + itemsText(x) + ' — ' + money(x.total)),
      itemsJoined: g.list.map(itemsText).join('; ')
    };
  }).sort((a, b) => b.totalN - a.totalN);
  return { groups, ledger };
}

export function matchSale(x, toks) {
  const hay = norm(x.customer + ' ' + x.billNo + ' ' + itemsText(x));
  return toks.every((k) => hay.includes(k));
}

export function viewSale(x) {
  const isDue = x.status === 'due';
  const methodLabel = x.method === 'online' ? 'Online / Bank' : 'Cash';
  return {
    id: x.id,
    billNo: x.billNo,
    customer: x.customer,
    when: fmt(x.date),
    typeLabel: x.type === 'bulk' ? 'Bulk order' : 'Single sale',
    itemsText: itemsText(x),
    total: money(x.total),
    discText: x.discountPct > 0 ? x.discountPct + '% off ' + money(x.subtotal) : '',
    isDue,
    statusLabel: isDue ? 'Not Paid (Due)' : 'Paid • ' + methodLabel,
    statusCls: isDue ? 'badge badge-due' : (x.method === 'online' ? 'badge badge-online' : 'badge badge-cash'),
    paidWhen: isDue ? '' : fmt(x.paidAt)
  };
}
