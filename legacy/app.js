/* Kheral Impourium — Tyre Stock & Sales Manager
 * Plain JS, no build step. All data lives in this browser's localStorage. */
(function () {
  'use strict';

  var KEYS = { stock: 'kheral_stock_v1', sales: 'kheral_sales_v1', billNo: 'kheral_billno_v1' };

  var state = {
    tab: 'stock', q: '', filter: 'all',
    stock: [], sales: [], billNo: 0, storageOk: true,
    aSize: '', aBrand: '', aRack: '', aQty: '', addMsg: '', addErr: '',
    mode: 'single', sName: '', sPrice: '', sDisc: '',
    bName: '', bQty: '4', bPrice: '', bItems: [], bDisc: '', bErr: '',
    customer: '', payStatus: '', payMethod: '', payAt: '', sellErr: '', sellMsg: '', lastSaleId: null,
    hq: '', pFilter: 'all', pq: '',
    modal: null, mMethod: 'cash', mAt: '', mErr: '',
    printDoc: null
  };

  var appEl = document.getElementById('app');
  var printEl = document.getElementById('print');

  /* ---------- storage ---------- */
  function load(k, fb) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch (e) { return fb; } }
  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  /* ---------- helpers ---------- */
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(v) { var x = parseFloat(v); return isFinite(x) ? x : 0; }
  function pct(v) { return Math.min(100, Math.max(0, num(v))); }
  function money(v) { var r = Math.round((Number(v) || 0) * 100) / 100; return 'NPR ' + r.toLocaleString('en-IN', { maximumFractionDigits: 2 }); }
  function fmt(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
  }
  function nowLocal() { var d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); }
  function norm(v) { return String(v == null ? '' : v).trim().replace(/\s+/g, ' ').toLowerCase(); }
  function clean(v) { return String(v == null ? '' : v).trim().replace(/\s+/g, ' '); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function tyreLabel(t) { return t.size + (t.brand ? ' ' + t.brand : ''); }
  function itemsText(sale) { return (sale.items || []).map(function (i) { return i.name + ' × ' + i.qty; }).join(', '); }
  function bills(n) { return n + (n === 1 ? ' bill' : ' bills'); }
  function sum(arr) { return arr.reduce(function (a, x) { return a + (Number(x.total) || 0); }, 0); }
  function tokensOf(q) { return norm(q).split(' ').filter(Boolean); }
  function uniq(arr) {
    var seen = {}, out = [];
    arr.forEach(function (v) { var k = norm(v); if (v && !seen[k]) { seen[k] = 1; out.push(v); } });
    return out;
  }
  function seg(on, extra) { return 'seg-btn' + (extra ? ' ' + extra : '') + (on ? ' seg-on' : ''); }
  function pressed(on) { return on ? 'true' : 'false'; }

  /* ---------- state ---------- */
  function setState(patch) { Object.assign(state, patch); render(); }
  function setStock(stock, extra) { store(KEYS.stock, stock); setState(Object.assign({ stock: stock }, extra || {})); }
  function setSales(sales, extra) { store(KEYS.sales, sales); setState(Object.assign({ sales: sales }, extra || {})); }

  /* ---------- actions ---------- */
  function adjust(id, d) {
    setStock(state.stock.map(function (t) { return t.id === id ? Object.assign({}, t, { qty: Math.max(0, (t.qty || 0) + d) }) : t; }));
  }

  function askDelete(id) {
    var t = state.stock.find(function (x) { return x.id === id; });
    if (!t) return;
    setState({ modal: { kind: 'delete', id: id, label: tyreLabel(t) + ' • Rack ' + t.rack + ' • Stock ' + t.qty } });
  }

  function confirmDelete() {
    var m = state.modal;
    if (!m) return;
    setStock(state.stock.filter(function (t) { return t.id !== m.id; }), { modal: null });
  }

  function addStock() {
    var s = state;
    var size = clean(s.aSize), brand = clean(s.aBrand), rack = clean(s.aRack);
    var qty = parseInt(s.aQty, 10);
    if (!size) return setState({ addErr: 'Enter the tyre size (e.g. 100/80-12).', addMsg: '' });
    if (!rack) return setState({ addErr: 'Enter the rack number or location (e.g. 2 Back).', addMsg: '' });
    if (!(qty >= 1)) return setState({ addErr: 'Enter a stock quantity of 1 or more.', addMsg: '' });
    var i = s.stock.findIndex(function (t) { return norm(t.size) === norm(size) && norm(t.brand) === norm(brand) && norm(t.rack) === norm(rack); });
    var stock, msg;
    if (i >= 0) {
      var t = s.stock[i];
      var nq = (t.qty || 0) + qty;
      stock = s.stock.slice();
      stock[i] = Object.assign({}, t, { qty: nq });
      msg = 'Merged with existing entry: ' + tyreLabel(t) + ' at Rack ' + t.rack + ' now has ' + nq + ' in stock (+' + qty + ').';
    } else {
      stock = s.stock.concat([{ id: uid(), size: size, brand: brand, rack: rack, qty: qty, addedAt: new Date().toISOString() }]);
      msg = 'Added ' + size + (brand ? ' ' + brand : '') + ' • Rack ' + rack + ' • Stock ' + qty + '.';
    }
    focusAfterRender = 'a-size';
    setStock(stock, { aSize: '', aBrand: '', aRack: '', aQty: '', addErr: '', addMsg: msg });
  }

  function addLine() {
    var s = state;
    var name = clean(s.bName), qty = parseInt(s.bQty, 10), unit = num(s.bPrice);
    if (!name) return setState({ bErr: 'Enter the tyre name or size for this line.' });
    if (!(qty >= 1)) return setState({ bErr: 'Enter a quantity of 1 or more.' });
    if (!(unit > 0)) return setState({ bErr: 'Enter the unit price in NPR.' });
    setState({ bItems: s.bItems.concat([{ id: uid(), name: name, qty: qty, unit: unit }]), bName: '', bPrice: '', bErr: '' });
  }

  function saveSale() {
    var s = state;
    var items, discountPct;
    if (s.mode === 'single') {
      var name = clean(s.sName), price = num(s.sPrice);
      if (!name) return setState({ sellErr: 'Enter the product name or tyre size.', sellMsg: '' });
      if (!(price > 0)) return setState({ sellErr: 'Enter the original price in NPR.', sellMsg: '' });
      items = [{ name: name, qty: 1, unit: price }];
      discountPct = pct(s.sDisc);
    } else {
      if (!s.bItems.length) return setState({ sellErr: 'Add at least one tyre line to the bulk order.', sellMsg: '' });
      items = s.bItems.map(function (i) { return { name: i.name, qty: i.qty, unit: i.unit }; });
      discountPct = pct(s.bDisc);
    }
    var customer = clean(s.customer);
    if (!customer) return setState({ sellErr: 'Enter the customer name.', sellMsg: '' });
    if (!s.payStatus) return setState({ sellErr: 'Choose a payment status: Paid or Not Paid (Due).', sellMsg: '' });
    if (s.payStatus === 'paid' && !s.payMethod) return setState({ sellErr: 'Choose how it was paid: Cash or Online / Bank.', sellMsg: '' });
    var paidAt = null;
    if (s.payStatus === 'paid') {
      if (s.payMethod === 'online') {
        var d = new Date(s.payAt);
        if (!s.payAt || isNaN(d.getTime())) return setState({ sellErr: 'Set the online / bank payment date and time.', sellMsg: '' });
        paidAt = d.toISOString();
      } else {
        paidAt = new Date().toISOString();
      }
    }
    var subtotal = items.reduce(function (a, i) { return a + i.qty * i.unit; }, 0);
    var discount = Math.round(subtotal * discountPct) / 100;
    var total = Math.round((subtotal - discount) * 100) / 100;
    var n = (Number(s.billNo) || 0) + 1;
    store(KEYS.billNo, n);
    var billNo = 'KI-' + String(n).padStart(4, '0');
    var sale = {
      id: uid(), billNo: billNo, date: new Date().toISOString(), customer: customer, type: s.mode,
      items: items, discountPct: discountPct, subtotal: subtotal, discount: discount, total: total,
      status: s.payStatus, method: s.payStatus === 'paid' ? s.payMethod : null, paidAt: paidAt
    };
    var statusText = sale.status === 'due' ? 'Not Paid (Due)' : (sale.method === 'cash' ? 'Paid by Cash' : 'Paid Online / Bank');
    setSales([sale].concat(s.sales), {
      billNo: n, sName: '', sPrice: '', sDisc: '', bItems: [], bName: '', bPrice: '', bDisc: '', bQty: '4',
      customer: '', payStatus: '', payMethod: '', payAt: '', sellErr: '', bErr: '', lastSaleId: sale.id,
      sellMsg: billNo + ' saved for ' + customer + ' — ' + money(total) + ' (' + statusText + '). Stock was not changed.'
    });
  }

  function openSettle(ids, title) {
    var amt = state.sales.filter(function (x) { return ids.indexOf(x.id) >= 0 && x.status === 'due'; })
      .reduce(function (a, x) { return a + x.total; }, 0);
    setState({ modal: { kind: 'settle', ids: ids, title: title, amount: amt }, mMethod: 'cash', mAt: nowLocal(), mErr: '' });
  }

  function confirmSettle() {
    var s = state, m = s.modal;
    if (!m) return;
    var d = new Date(s.mAt);
    if (!s.mAt || isNaN(d.getTime())) return setState({ mErr: 'Set the payment date and time.' });
    var paidAt = d.toISOString();
    setSales(s.sales.map(function (x) {
      return (m.ids.indexOf(x.id) >= 0 && x.status === 'due') ? Object.assign({}, x, { status: 'paid', method: s.mMethod, paidAt: paidAt }) : x;
    }), { modal: null });
  }

  function doPrint(doc) {
    setState({ printDoc: doc });
    setTimeout(function () { try { window.print(); } catch (e) {} }, 150);
  }

  /* ---------- derived view data ---------- */
  function viewSale(x) {
    var isDue = x.status === 'due';
    var methodLabel = x.method === 'online' ? 'Online / Bank' : 'Cash';
    return {
      id: x.id, billNo: x.billNo, customer: x.customer, when: fmt(x.date),
      typeLabel: x.type === 'bulk' ? 'Bulk order' : 'Single sale',
      itemsText: itemsText(x),
      total: money(x.total),
      discText: x.discountPct > 0 ? x.discountPct + '% off ' + money(x.subtotal) : '',
      isDue: isDue,
      statusLabel: isDue ? 'Not Paid (Due)' : 'Paid • ' + methodLabel,
      statusCls: isDue ? 'badge badge-due' : (x.method === 'online' ? 'badge badge-online' : 'badge badge-cash'),
      paidWhen: isDue ? '' : fmt(x.paidAt)
    };
  }

  function sortedStock() {
    return state.stock.slice().sort(function (a, b) {
      return String(a.size).localeCompare(String(b.size), undefined, { numeric: true }) ||
        String(a.brand || '').localeCompare(String(b.brand || '')) ||
        String(a.rack).localeCompare(String(b.rack), undefined, { numeric: true });
    });
  }

  function totals() {
    var sales = state.sales;
    var cash = sales.filter(function (x) { return x.status === 'paid' && x.method === 'cash'; });
    var online = sales.filter(function (x) { return x.status === 'paid' && x.method === 'online'; });
    var due = sales.filter(function (x) { return x.status === 'due'; });
    return { cash: cash, online: online, due: due };
  }

  function ledgerOf(due) {
    var groups = {}, order = [];
    due.forEach(function (x) {
      var k = norm(x.customer);
      if (!groups[k]) { groups[k] = { customer: x.customer, list: [] }; order.push(k); }
      groups[k].list.push(x);
    });
    var ledger = order.map(function (k) {
      var g = groups[k];
      return {
        key: k, customer: g.customer, count: g.list.length, ids: g.list.map(function (x) { return x.id; }),
        billsText: bills(g.list.length) + ' unpaid',
        total: money(sum(g.list)), totalN: sum(g.list),
        items: g.list.map(function (x) { return x.billNo + ': ' + itemsText(x) + ' — ' + money(x.total); }),
        itemsJoined: g.list.map(itemsText).join('; ')
      };
    }).sort(function (a, b) { return b.totalN - a.totalN; });
    return { groups: groups, ledger: ledger };
  }

  function matchSale(x, toks) {
    var hay = norm(x.customer + ' ' + x.billNo + ' ' + itemsText(x));
    return toks.every(function (k) { return hay.indexOf(k) >= 0; });
  }

  /* ---------- icons ---------- */
  var ICON = {
    print: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9V3h12v6"></path><rect x="3" y="9" width="18" height="8" rx="2"></rect><path d="M6 14h12v7H6z"></path></svg>',
    search: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.5-3.5"></path></svg>',
    trash: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"></path><path d="M9 7V4h6v3"></path><path d="M6 7l1 13h10l1-13"></path></svg>',
    plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg>',
    x: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>',
    logo: '<svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="20" fill="none" stroke="#F2B418" stroke-width="6"></circle><circle cx="22" cy="22" r="20" fill="none" stroke="#1C1B19" stroke-width="2" stroke-dasharray="3 4"></circle><circle cx="22" cy="22" r="7" fill="#F2B418"></circle><circle cx="22" cy="22" r="2.5" fill="#1C1B19"></circle></svg>'
  };

  /* ---------- small template pieces ---------- */
  function options(list) { return list.map(function (o) { return '<option value="' + esc(o) + '"></option>'; }).join(''); }
  function chipsHtml(list, current, action) {
    return list.map(function (d) {
      var on = current === d[0];
      return '<button type="button" class="chip' + (on ? ' chip-on' : '') + '" aria-pressed="' + pressed(on) + '" data-action="' + action + '" data-v="' + d[0] + '">' +
        esc(d[1]) + ' <span class="count">' + d[2] + '</span></button>';
    }).join('');
  }
  function stat(cls, k, v, n) {
    return '<div class="card stat' + (cls ? ' ' + cls : '') + '"><div class="stat-k">' + esc(k) + '</div><div class="stat-v h">' + esc(v) + '</div>' +
      (n != null ? '<div class="stat-n">' + esc(n) + '</div>' : '') + '</div>';
  }
  function msg(cls, text, role) { return text ? '<p class="' + cls + '" role="' + role + '">' + esc(text) + '</p>' : ''; }
  function searchBox(id, bind, value, placeholder, label, style) {
    return '<div class="search"' + (style ? ' style="' + style + '"' : '') + '>' + ICON.search +
      '<input id="' + id + '" class="input" type="search" autocomplete="off"' + (label ? ' aria-label="' + esc(label) + '"' : '') +
      ' placeholder="' + esc(placeholder) + '" value="' + esc(value) + '" data-bind="' + bind + '"></div>';
  }
  function saleActions(x) {
    return (x.isDue ? '<button type="button" class="btn btn-green btn-sm" data-action="markPaid" data-id="' + esc(x.id) + '">Mark Paid</button>' : '') +
      '<button type="button" class="btn btn-ghost btn-sm" data-action="printBill" data-id="' + esc(x.id) + '">Print Bill</button>';
  }

  /* ---------- views ---------- */
  function viewHeader() {
    var tabs = [['stock', 'Stock'], ['add', 'Add Stock'], ['sell', 'Sell & Bills'], ['payments', 'Payments & Dues']].map(function (d) {
      var on = state.tab === d[0];
      return '<button type="button" id="tab-' + d[0] + '" class="tab' + (on ? ' tab-on' : '') + '"' + (on ? ' aria-current="page"' : '') +
        ' data-action="tab" data-v="' + d[0] + '">' + esc(d[1]) + '</button>';
    }).join('');
    return '<header class="top"><div class="wrap top-in"><div class="brand">' + ICON.logo +
      '<div><div class="h brand-name">Kheral Impourium</div><div class="brand-sub">Tyre Stock &amp; Sales Manager</div></div></div>' +
      '<nav class="tabs" aria-label="Sections">' + tabs + '</nav></div></header>' +
      (state.storageOk ? '' : '<div class="banner"><div class="wrap">Browser storage is blocked in this view, so records will not survive a refresh. Open the app in a normal browser tab to keep your data.</div></div>');
  }

  function viewStock() {
    var s = state, stock = s.stock;
    var sorted = sortedStock();
    var tokens = tokensOf(s.q);
    var matched = sorted.filter(function (t) {
      var hay = norm(t.size + ' ' + (t.brand || '') + ' ' + t.rack);
      var tight = hay.replace(/\s/g, '');
      return tokens.every(function (k) { return hay.indexOf(k) >= 0 || tight.indexOf(k) >= 0; });
    });
    var availN = matched.filter(function (t) { return t.qty > 0; }).length;
    var outN = matched.length - availN;
    var shown = matched.filter(function (t) { return s.filter === 'all' || (s.filter === 'avail' ? t.qty > 0 : t.qty <= 0); });
    function readoutOf(t) { return tyreLabel(t) + ' is ' + (t.qty > 0 ? 'available' : 'out of stock') + ' • Rack Number: ' + t.rack + ' • Stock: ' + t.qty; }

    var readout = '';
    if (tokens.length) {
      if (matched.length === 0) readout = 'No tyre found for “' + clean(s.q) + '”.';
      else if (matched.length === 1) readout = readoutOf(matched[0]);
      else readout = matched.length + ' matches • ' + availN + ' available • ' + outN + ' out of stock';
    }
    var statUnits = stock.reduce(function (a, t) { return a + (t.qty || 0); }, 0);
    var statOut = stock.filter(function (t) { return !(t.qty > 0); }).length;

    var cards = shown.map(function (t) {
      var ok = t.qty > 0;
      return '<article class="card tyre"><div class="tyre-top"><div><div class="h tyre-size">' + esc(t.size) + '</div>' +
        '<div class="muted sm">' + esc(t.brand || 'No brand') + '</div></div>' +
        '<span class="badge ' + (ok ? 'badge-ok' : 'badge-out') + '">' + (ok ? 'Available' : 'Out of stock') + '</span></div>' +
        '<p class="readout-line">' + esc(readoutOf(t)) + '</p>' +
        '<div class="tyre-meta"><div><div class="k">Rack</div><div class="v">' + esc(t.rack) + '</div></div>' +
        '<div><div class="k">Stock</div><div class="v-big h">' + esc(t.qty) + '</div></div></div>' +
        '<div class="tyre-actions">' +
        '<button type="button" class="btn btn-ghost btn-sq" aria-label="Decrease ' + esc(t.size) + ' stock by 1"' + (ok ? '' : ' disabled') + ' data-action="dec" data-id="' + esc(t.id) + '">−1</button>' +
        '<button type="button" class="btn btn-ghost btn-sq" aria-label="Increase ' + esc(t.size) + ' stock by 1" data-action="inc" data-id="' + esc(t.id) + '">+1</button>' +
        '<button type="button" class="btn btn-ghost btn-sm btn-del" aria-label="Delete ' + esc(t.size) + ' at rack ' + esc(t.rack) + '" data-action="askDelete" data-id="' + esc(t.id) + '">' + ICON.trash + 'Delete</button>' +
        '</div></article>';
    }).join('');

    return '<section class="stack" aria-labelledby="stock-h">' +
      '<div class="sec-head"><div class="stack-sm"><h1 id="stock-h" class="h sec-title">Stock</h1>' +
      '<p class="muted">Search by tyre size, brand or rack number. Adjust quantities by hand with −1 / +1.</p></div>' +
      '<button type="button" class="btn btn-ghost" data-action="printStock">' + ICON.print + 'Print Stock Sheet</button></div>' +
      '<div class="stats">' + stat('', 'Tyre models', stock.length) + stat('', 'Units in stock', statUnits) + stat('', 'Out of stock', statOut) + '</div>' +
      '<div class="card pad stack-sm"><label class="label" for="ki-search">Search stock</label>' +
      '<div class="search">' + ICON.search + '<input id="ki-search" class="input" type="search" autocomplete="off" placeholder="e.g. 100/80-12, MRF, 2 Back" value="' + esc(s.q) + '" data-bind="q"></div>' +
      '<div class="chips" role="group" aria-label="Filter stock">' +
      chipsHtml([['all', 'All Items', matched.length], ['avail', 'Available Only', availN], ['out', 'Out of Stock', outN]], s.filter, 'filter') + '</div>' +
      (readout ? '<p class="readout" role="status">' + esc(readout) + '</p>' : '') + '</div>' +
      (stock.length === 0 ? '<div class="card empty"><p class="h sub-title">No tyres in stock yet</p><p class="muted">Add your first tyre with its size, brand and rack number.</p>' +
        '<button type="button" class="btn btn-amber" data-action="tab" data-v="add">Add Stock</button></div>' : '') +
      (stock.length > 0 && shown.length === 0 ? '<div class="card empty"><p class="muted">Nothing matches this search and filter.</p></div>' : '') +
      '<div class="tyre-grid">' + cards + '</div></section>';
  }

  function viewAdd() {
    var s = state;
    var brandOptions = uniq(s.stock.map(function (t) { return t.brand; }).concat(['MRF', 'CEAT', 'Apollo', 'TVS', 'JK Tyre', 'Bridgestone', 'Michelin', 'Yokohama']));
    var rackOptions = uniq(s.stock.map(function (t) { return t.rack; }));
    return '<section class="stack" aria-labelledby="add-h" style="max-width:760px">' +
      '<div class="stack-sm"><h1 id="add-h" class="h sec-title">Add Stock</h1>' +
      '<p class="muted">Same size, brand and rack as an existing entry? The quantity is added to that entry instead of creating a duplicate.</p></div>' +
      '<form id="add-form" class="card pad stack" novalidate><div class="form-grid">' +
      '<div class="field"><label class="label" for="a-size">Tyre Size <span class="req">*</span></label><input id="a-size" class="input" placeholder="e.g. 100/80-12" value="' + esc(s.aSize) + '" data-bind="aSize"></div>' +
      '<div class="field"><label class="label" for="a-brand">Brand (optional)</label><input id="a-brand" class="input" placeholder="e.g. MRF" list="ki-brands" value="' + esc(s.aBrand) + '" data-bind="aBrand"></div>' +
      '<div class="field"><label class="label" for="a-rack">Rack Number / Location <span class="req">*</span></label><input id="a-rack" class="input" placeholder="e.g. 2 Back" list="ki-racks" value="' + esc(s.aRack) + '" data-bind="aRack"></div>' +
      '<div class="field"><label class="label" for="a-qty">Stock Quantity <span class="req">*</span></label><input id="a-qty" class="input" type="number" min="1" step="1" inputmode="numeric" placeholder="e.g. 3" value="' + esc(s.aQty) + '" data-bind="aQty"></div>' +
      '</div><datalist id="ki-brands">' + options(brandOptions) + '</datalist><datalist id="ki-racks">' + options(rackOptions) + '</datalist>' +
      msg('err-msg', s.addErr, 'alert') + (s.addErr ? '' : msg('ok-msg', s.addMsg, 'status')) +
      '<div class="row"><button type="submit" class="btn btn-amber">' + ICON.plus + 'Add to Stock</button>' +
      '<button type="button" class="btn btn-ghost" data-action="tab" data-v="stock">View Stock</button></div></form></section>';
  }

  function viewSell() {
    var s = state, sales = s.sales;
    var tyreOptions = uniq(sortedStock().map(tyreLabel));
    var customerOptions = uniq(sales.map(function (x) { return x.customer; }));
    var T = totals();

    var formTop;
    if (s.mode === 'single') {
      var sp = num(s.sPrice), sd = pct(s.sDisc), sDiscAmt = Math.round(sp * sd) / 100;
      formTop = '<div class="stack-sm">' +
        '<div class="field"><label class="label" for="s-name">Product Name / Tyre Size</label><input id="s-name" class="input" list="ki-tyres" autocomplete="off" placeholder="e.g. 100/80-12 MRF" value="' + esc(s.sName) + '" data-bind="sName"></div>' +
        '<div class="form-grid">' +
        '<div class="field"><label class="label" for="s-price">Original Price (NPR)</label><input id="s-price" class="input" type="number" min="0" step="any" inputmode="decimal" placeholder="e.g. 1200" value="' + esc(s.sPrice) + '" data-bind="sPrice"></div>' +
        '<div class="field"><label class="label" for="s-disc">Discount %</label><input id="s-disc" class="input" type="number" min="0" max="100" step="any" inputmode="decimal" placeholder="e.g. 15" value="' + esc(s.sDisc) + '" data-bind="sDisc"></div>' +
        '</div><div class="calc" aria-live="polite">' +
        '<div class="calc-row"><span>Original price</span><span>' + esc(money(sp)) + '</span></div>' +
        '<div class="calc-row"><span>Discount (' + sd + '%)</span><span>− ' + esc(money(sDiscAmt)) + '</span></div>' +
        '<div class="calc-total"><span>Final price</span><span class="calc-big h">' + esc(money(sp - sDiscAmt)) + '</span></div></div></div>';
    } else {
      var bSub = s.bItems.reduce(function (a, i) { return a + i.qty * i.unit; }, 0), bd = pct(s.bDisc);
      var bDiscAmt = Math.round(bSub * bd) / 100;
      var bUnits = s.bItems.reduce(function (a, i) { return a + i.qty; }, 0);
      var lines = s.bItems.map(function (i, idx) {
        return '<div class="line"><span class="muted">' + (idx + 1) + '</span>' +
          '<span><strong>' + esc(i.name) + '</strong><br><span class="muted sm">' + i.qty + ' × ' + esc(money(i.unit)) + '</span></span>' +
          '<span class="num"><strong>' + esc(money(i.qty * i.unit)) + '</strong></span>' +
          '<button type="button" class="icon-btn" aria-label="Remove ' + esc(i.name) + '" data-action="removeLine" data-id="' + esc(i.id) + '">' + ICON.x + '</button></div>';
      }).join('');
      formTop = '<div class="stack-sm"><div class="line-add">' +
        '<div class="field"><label class="label" for="b-name">Tyre Name</label><input id="b-name" class="input" list="ki-tyres" autocomplete="off" placeholder="e.g. 90/90-12 CEAT" value="' + esc(s.bName) + '" data-bind="bName"></div>' +
        '<div class="field"><label class="label" for="b-qty">Quantity</label><input id="b-qty" class="input" type="number" min="1" step="1" inputmode="numeric" value="' + esc(s.bQty) + '" data-bind="bQty"></div>' +
        '<div class="field"><label class="label" for="b-price">Unit Price (NPR)</label><input id="b-price" class="input" type="number" min="0" step="any" inputmode="decimal" placeholder="e.g. 1500" value="' + esc(s.bPrice) + '" data-bind="bPrice"></div>' +
        '<button type="button" class="btn" data-action="addLine">Add Item</button></div>' +
        msg('err-msg', s.bErr, 'alert') +
        (lines ? '<div class="lines">' + lines + '</div>' : '<p class="note">No items yet. Add each tyre line with its quantity and unit price.</p>') +
        (lines && bUnits < 3 ? '<p class="note">Bulk orders are usually 3 or more tyres. This order has ' + bUnits + ' so far.</p>' : '') +
        '<div class="field"><label class="label" for="b-disc">Bulk Discount %</label><input id="b-disc" class="input" type="number" min="0" max="100" step="any" inputmode="decimal" placeholder="e.g. 10" value="' + esc(s.bDisc) + '" data-bind="bDisc"></div>' +
        '<div class="calc" aria-live="polite">' +
        '<div class="calc-row"><span>Subtotal (' + bUnits + ' tyres)</span><span>' + esc(money(bSub)) + '</span></div>' +
        '<div class="calc-row"><span>Bulk discount (' + bd + '%)</span><span>− ' + esc(money(bDiscAmt)) + '</span></div>' +
        '<div class="calc-total"><span>Order total</span><span class="calc-big h">' + esc(money(bSub - bDiscAmt)) + '</span></div></div></div>';
    }

    var isPaid = s.payStatus === 'paid', isDue = s.payStatus === 'due';
    var form = '<div class="card pad stack sell-form">' +
      '<div class="seg" role="group" aria-label="Sale type">' +
      '<button type="button" class="' + seg(s.mode === 'single') + '" aria-pressed="' + pressed(s.mode === 'single') + '" data-action="mode" data-v="single">Single Sale</button>' +
      '<button type="button" class="' + seg(s.mode === 'bulk') + '" aria-pressed="' + pressed(s.mode === 'bulk') + '" data-action="mode" data-v="bulk">Bulk Order (3+)</button></div>' +
      '<datalist id="ki-tyres">' + options(tyreOptions) + '</datalist>' + formTop +
      '<div class="field"><label class="label" for="c-name">Customer Name</label><input id="c-name" class="input" list="ki-customers" autocomplete="off" placeholder="e.g. Ram Bahadur" value="' + esc(s.customer) + '" data-bind="customer">' +
      '<datalist id="ki-customers">' + options(customerOptions) + '</datalist></div>' +
      '<div class="field"><span class="label" id="pay-l">Payment Status</span><div class="seg" role="group" aria-labelledby="pay-l">' +
      '<button type="button" class="' + seg(isPaid, 'seg-paid') + '" aria-pressed="' + pressed(isPaid) + '" data-action="payStatus" data-v="paid">Paid</button>' +
      '<button type="button" class="' + seg(isDue, 'seg-due') + '" aria-pressed="' + pressed(isDue) + '" data-action="payStatus" data-v="due">Not Paid (Due)</button></div></div>' +
      (isPaid ? '<div class="field"><span class="label" id="meth-l">Payment Method</span><div class="seg" role="group" aria-labelledby="meth-l">' +
        '<button type="button" class="' + seg(s.payMethod === 'cash') + '" aria-pressed="' + pressed(s.payMethod === 'cash') + '" data-action="payMethod" data-v="cash">Cash</button>' +
        '<button type="button" class="' + seg(s.payMethod === 'online') + '" aria-pressed="' + pressed(s.payMethod === 'online') + '" data-action="payMethod" data-v="online">Online / Bank</button></div></div>' : '') +
      (isPaid && s.payMethod === 'online' ? '<div class="field"><label class="label" for="pay-at">Online / Bank payment date &amp; time</label><input id="pay-at" class="input" type="datetime-local" value="' + esc(s.payAt) + '" data-bind="payAt"></div>' : '') +
      (isDue ? '<p class="note">Saved as unpaid. Use Mark Paid on the record to settle it later.</p>' : '') +
      msg('err-msg', s.sellErr, 'alert') +
      (s.sellMsg && !s.sellErr ? '<div class="ok-msg stack-sm" role="status"><span>' + esc(s.sellMsg) + '</span>' +
        '<div class="row"><button type="button" class="btn btn-ghost btn-sm" data-action="printLast">Print this bill</button></div></div>' : '') +
      '<button type="button" class="btn btn-amber btn-wide" data-action="saveSale">Save Sale</button></div>';

    var hTokens = tokensOf(s.hq);
    var rows = sales.filter(function (x) { return matchSale(x, hTokens); }).map(viewSale);
    var hist = rows.map(function (x) {
      return '<article class="card sale"><div class="sale-top"><div>' +
        '<div><strong>' + esc(x.customer) + '</strong> <span class="muted sm">• ' + esc(x.billNo) + ' • ' + esc(x.typeLabel) + '</span></div>' +
        '<div class="muted sm">' + esc(x.when) + '</div></div>' +
        '<div><div class="sale-total h">' + esc(x.total) + '</div><div class="muted sm" style="text-align:right">' + esc(x.discText) + '</div></div></div>' +
        '<p class="sale-items">' + esc(x.itemsText) + '</p>' +
        '<div class="row" style="justify-content:space-between"><div class="row"><span class="' + x.statusCls + '">' + esc(x.statusLabel) + '</span>' +
        '<span class="muted sm">' + esc(x.paidWhen) + '</span></div><div class="row">' + saleActions(x) + '</div></div></article>';
    }).join('');

    var history = '<div class="stack sell-hist"><div class="sec-head"><h2 class="h sub-title">Sales History</h2><span class="muted sm">' + bills(sales.length) + ' saved</span></div>' +
      '<div class="stats">' +
      stat('stat-cash', 'Paid (Cash)', money(sum(T.cash)), bills(T.cash.length)) +
      stat('stat-online', 'Paid (Online / Bank)', money(sum(T.online)), bills(T.online.length)) +
      stat('stat-due', 'Not Paid (Due)', money(sum(T.due)), bills(T.due.length)) + '</div>' +
      searchBox('h-search', 'hq', s.hq, 'Search customer, bill no. or tyre', 'Search sales history') +
      (rows.length === 0 ? '<div class="card empty"><p class="muted">' + (sales.length === 0 ? 'No sales recorded yet.' : 'No sales match this search.') + '</p></div>' : '') +
      '<div class="hist-list">' + hist + '</div></div>';

    return '<section class="stack" aria-labelledby="sell-h"><div class="stack-sm"><h1 id="sell-h" class="h sec-title">Sell, Discount &amp; Bulk Orders</h1>' +
      '<p class="muted">Recording a sale does not change stock. Adjust stock by hand in the Stock section when needed.</p></div>' +
      '<div class="sell-layout">' + form + history + '</div></section>';
  }

  function viewPayments() {
    var s = state, sales = s.sales;
    var T = totals();
    var L = ledgerOf(T.due).ledger;
    var pTokens = tokensOf(s.pq);
    var filterFn = function (x) {
      if (s.pFilter === 'all') return true;
      if (s.pFilter === 'cash') return x.status === 'paid' && x.method === 'cash';
      if (s.pFilter === 'online') return x.status === 'paid' && x.method === 'online';
      return x.status === 'due';
    };
    var rows = sales.filter(filterFn).filter(function (x) { return matchSale(x, pTokens); }).map(viewSale);

    var ledger = L.map(function (g) {
      return '<article class="card ledger-card stat-due"><div class="tyre-top"><div><div class="h sub-title">' + esc(g.customer) + '</div>' +
        '<div class="muted sm">' + esc(g.billsText) + '</div></div><span class="badge badge-due">Due</span></div>' +
        '<div class="ledger-amt h">' + esc(g.total) + '</div>' +
        '<ul class="ledger-items">' + g.items.map(function (it) { return '<li>' + esc(it) + '</li>'; }).join('') + '</ul>' +
        '<div class="row"><button type="button" class="btn btn-green btn-sm" data-action="settleAll" data-key="' + esc(g.key) + '">Settle All</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="printStatement" data-key="' + esc(g.key) + '">Print Statement</button></div></article>';
    }).join('');

    var table = rows.map(function (x) {
      return '<div class="tr"><span><strong>' + esc(x.billNo) + '</strong></span><span class="sm">' + esc(x.when) + '</span>' +
        '<span>' + esc(x.customer) + '</span><span class="sm">' + esc(x.itemsText) + '</span>' +
        '<span class="num"><strong>' + esc(x.total) + '</strong></span>' +
        '<span><span class="' + x.statusCls + '">' + esc(x.statusLabel) + '</span><br><span class="muted sm">' + esc(x.paidWhen) + '</span></span>' +
        '<span class="row">' + saleActions(x) + '</span></div>';
    }).join('');

    return '<section class="stack" aria-labelledby="pay-h">' +
      '<div class="sec-head"><div class="stack-sm"><h1 id="pay-h" class="h sec-title">Payment Sheet &amp; Due Ledger</h1><p class="muted">Live totals from every saved bill.</p></div>' +
      '<button type="button" class="btn btn-ghost" data-action="printPayments">' + ICON.print + 'Print Payment Sheet</button></div>' +
      '<div class="stats4">' +
      stat('stat-cash', 'Paid (Cash)', money(sum(T.cash)), bills(T.cash.length)) +
      stat('stat-online', 'Paid (Online / Bank)', money(sum(T.online)), bills(T.online.length)) +
      stat('stat-all', 'Total Paid Combined', money(sum(T.cash) + sum(T.online)), bills(T.cash.length + T.online.length)) +
      stat('stat-due', 'Not Paid (Pending Due)', money(sum(T.due)), L.length + (L.length === 1 ? ' customer' : ' customers')) + '</div>' +
      '<div class="stack-sm"><h2 class="h sub-title">Who Didn’t Pay — Credit Ledger</h2>' +
      (L.length === 0 ? '<div class="card empty"><p class="muted">No pending dues. Every bill is paid.</p></div>' : '') +
      '<div class="ledger">' + ledger + '</div></div>' +
      '<div class="stack-sm"><h2 class="h sub-title">Payment Sheet</h2><div class="row" style="justify-content:space-between">' +
      '<div class="chips" role="group" aria-label="Filter transactions">' +
      chipsHtml([['all', 'All', sales.length], ['cash', 'Paid (Cash)', T.cash.length], ['online', 'Paid (Online/Bank)', T.online.length], ['due', 'Not Paid (Due)', T.due.length]], s.pFilter, 'pFilter') + '</div>' +
      searchBox('p-search', 'pq', s.pq, 'Search customer or tyre', 'Search transactions', 'flex:1 1 260px;max-width:380px') + '</div>' +
      '<div class="tbl-box"><div class="tbl"><div class="tr th"><span>Bill</span><span>Date</span><span>Customer</span><span>Items</span><span class="num">Amount</span><span>Status</span><span>Actions</span></div>' +
      table + (rows.length === 0 ? '<div class="empty"><p class="muted">No transactions match.</p></div>' : '') + '</div></div></div></section>';
  }

  function viewModal() {
    var m = state.modal;
    if (!m) return '';
    if (m.kind === 'delete') {
      return '<div class="overlay" data-action="overlay"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="del-h">' +
        '<h2 id="del-h" class="h sub-title">Delete this tyre?</h2><p>' + esc(m.label) + '</p>' +
        '<p class="muted sm">The entry is removed from stock. Saved bills are not affected.</p>' +
        '<div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" data-action="closeModal">Cancel</button>' +
        '<button type="button" id="modal-primary" class="btn btn-danger" data-action="confirmDelete">Delete</button></div></div></div>';
    }
    var s = state;
    return '<div class="overlay" data-action="overlay"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="set-h">' +
      '<h2 id="set-h" class="h sub-title">' + esc(m.title) + '</h2><p>Amount received: <strong>' + esc(money(m.amount)) + '</strong></p>' +
      '<div class="field"><span class="label" id="sm-l">Paid by</span><div class="seg" role="group" aria-labelledby="sm-l">' +
      '<button type="button" class="' + seg(s.mMethod === 'cash') + '" aria-pressed="' + pressed(s.mMethod === 'cash') + '" data-action="mMethod" data-v="cash">Cash</button>' +
      '<button type="button" class="' + seg(s.mMethod === 'online') + '" aria-pressed="' + pressed(s.mMethod === 'online') + '" data-action="mMethod" data-v="online">Online / Bank</button></div></div>' +
      '<div class="field"><label class="label" for="m-at">Payment date &amp; time</label><input id="m-at" class="input" type="datetime-local" value="' + esc(s.mAt) + '" data-bind="mAt"></div>' +
      msg('err-msg', s.mErr, 'alert') +
      '<div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" data-action="closeModal">Cancel</button>' +
      '<button type="button" id="modal-primary" class="btn btn-green" data-action="confirmSettle">Mark as Paid</button></div></div></div>';
  }

  /* ---------- print documents ---------- */
  function viewPrint() {
    var pd = state.printDoc;
    if (!pd) return '';
    var sales = state.sales, M = money;
    var title = '', subtitle = '', body = '';

    if (pd.kind === 'bill') {
      var x = sales.find(function (y) { return y.id === pd.saleId; });
      if (!x) return '';
      title = x.status === 'due' ? 'Invoice' : 'Receipt'; subtitle = x.billNo;
      body = '<div class="p-meta"><div><strong>Bill No:</strong> ' + esc(x.billNo) + '</div><div><strong>Date:</strong> ' + esc(fmt(x.date)) + '</div>' +
        '<div><strong>Customer:</strong> ' + esc(x.customer) + '</div><div><strong>Sale type:</strong> ' + (x.type === 'bulk' ? 'Bulk order' : 'Single sale') + '</div></div>' +
        '<div class="p-tbl"><div class="p-tr p-th c-bill"><span>#</span><span>Item</span><span class="p-r">Qty</span><span class="p-r">Unit Price</span><span class="p-r">Amount</span></div>' +
        x.items.map(function (i, idx) {
          return '<div class="p-tr c-bill"><span>' + (idx + 1) + '</span><span>' + esc(i.name) + '</span><span class="p-r">' + i.qty + '</span><span class="p-r">' + esc(M(i.unit)) + '</span><span class="p-r">' + esc(M(i.qty * i.unit)) + '</span></div>';
        }).join('') + '</div>' +
        '<div class="p-totals"><div class="p-trow"><span>Subtotal</span><span>' + esc(M(x.subtotal)) + '</span></div>' +
        '<div class="p-trow"><span>Discount (' + (x.discountPct || 0) + '%)</span><span>− ' + esc(M(x.discount)) + '</span></div>' +
        '<div class="p-trow p-grand"><span>Total</span><span>' + esc(M(x.total)) + '</span></div></div>' +
        '<div class="p-status">Payment: ' + esc(x.status === 'due' ? 'NOT PAID (DUE) — ' + M(x.total) + ' pending' : 'PAID by ' + (x.method === 'online' ? 'Online / Bank' : 'Cash') + ' on ' + fmt(x.paidAt)) + '</div>' +
        '<div class="p-foot"><span>Thank you for your business.</span><span class="p-sign">Authorised signature</span></div>';
    } else if (pd.kind === 'stock') {
      var stock = state.stock;
      var out = stock.filter(function (t) { return !(t.qty > 0); }).length;
      title = 'Stock Sheet'; subtitle = stock.length + ' tyre models';
      body = '<div class="p-meta"><div><strong>Tyre models:</strong> ' + stock.length + '</div><div><strong>Units in stock:</strong> ' + stock.reduce(function (a, t) { return a + (t.qty || 0); }, 0) + '</div>' +
        '<div><strong>Available models:</strong> ' + (stock.length - out) + '</div><div><strong>Out of stock:</strong> ' + out + '</div></div>' +
        '<div class="p-tbl"><div class="p-tr p-th c-stock"><span>S.N.</span><span>Tyre Size</span><span>Brand</span><span>Rack Number</span><span class="p-r">Stock</span><span>Status</span></div>' +
        sortedStock().map(function (t, idx) {
          return '<div class="p-tr c-stock"><span>' + (idx + 1) + '</span><span><strong>' + esc(t.size) + '</strong></span><span>' + esc(t.brand || '—') + '</span><span>' + esc(t.rack) + '</span><span class="p-r">' + esc(t.qty) + '</span><span>' + (t.qty > 0 ? 'Available' : 'Out of stock') + '</span></div>';
        }).join('') + '</div>';
    } else if (pd.kind === 'statement') {
      var g = ledgerOf(totals().due).groups[pd.key];
      if (!g) return '';
      title = 'Due Statement'; subtitle = g.customer;
      body = '<div class="p-meta"><div><strong>Customer:</strong> ' + esc(g.customer) + '</div><div><strong>Unpaid bills:</strong> ' + g.list.length + '</div></div>' +
        '<div class="p-tbl"><div class="p-tr p-th c-stmt"><span>Bill No</span><span>Date</span><span>Items</span><span class="p-r">Amount Due</span></div>' +
        g.list.map(function (x) {
          return '<div class="p-tr c-stmt"><span>' + esc(x.billNo) + '</span><span>' + esc(fmt(x.date)) + '</span><span>' + esc(itemsText(x)) + '</span><span class="p-r">' + esc(M(x.total)) + '</span></div>';
        }).join('') + '</div>' +
        '<div class="p-totals"><div class="p-trow p-grand"><span>Total Pending Due</span><span>' + esc(M(sum(g.list))) + '</span></div></div>' +
        '<div class="p-foot"><span>Please settle the pending amount at your earliest convenience.</span><span class="p-sign">Authorised signature</span></div>';
    } else if (pd.kind === 'payments') {
      var T = totals(), L = ledgerOf(T.due).ledger;
      title = 'Payment Sheet'; subtitle = sales.length + ' transactions';
      body = '<div class="p-h2">Summary</div><div class="p-tbl"><div class="p-tr p-th c-sum"><span>Category</span><span class="p-r">Bills</span><span class="p-r">Amount</span></div>' +
        '<div class="p-tr c-sum"><span>Paid (Cash)</span><span class="p-r">' + T.cash.length + '</span><span class="p-r">' + esc(M(sum(T.cash))) + '</span></div>' +
        '<div class="p-tr c-sum"><span>Paid (Online / Bank)</span><span class="p-r">' + T.online.length + '</span><span class="p-r">' + esc(M(sum(T.online))) + '</span></div>' +
        '<div class="p-tr c-sum"><span><strong>Total Paid Combined</strong></span><span class="p-r">' + (T.cash.length + T.online.length) + '</span><span class="p-r"><strong>' + esc(M(sum(T.cash) + sum(T.online))) + '</strong></span></div>' +
        '<div class="p-tr c-sum"><span><strong>Not Paid (Pending Due)</strong> — ' + L.length + (L.length === 1 ? ' customer' : ' customers') + '</span><span class="p-r">' + T.due.length + '</span><span class="p-r"><strong>' + esc(M(sum(T.due))) + '</strong></span></div></div>' +
        '<div class="p-h2">Due Ledger — Who Didn’t Pay</div>' +
        (L.length === 0 ? '<p>No pending dues.</p>' :
          '<div class="p-tbl"><div class="p-tr p-th c-ledg"><span>Customer</span><span class="p-r">Bills</span><span>Unpaid Items</span><span class="p-r">Due</span></div>' +
          L.map(function (g) {
            return '<div class="p-tr c-ledg"><span><strong>' + esc(g.customer) + '</strong></span><span class="p-r">' + g.count + '</span><span>' + esc(g.itemsJoined) + '</span><span class="p-r">' + esc(g.total) + '</span></div>';
          }).join('') + '</div>') +
        '<div class="p-h2">All Transactions</div><div class="p-tbl"><div class="p-tr p-th c-pay"><span>Bill</span><span>Date</span><span>Customer</span><span>Items</span><span class="p-r">Amount</span><span>Status</span></div>' +
        sales.map(viewSale).map(function (x) {
          return '<div class="p-tr c-pay"><span>' + esc(x.billNo) + '</span><span>' + esc(x.when) + '</span><span>' + esc(x.customer) + '</span><span>' + esc(x.itemsText) + '</span><span class="p-r">' + esc(x.total) + '</span>' +
            '<span>' + esc(x.statusLabel) + '<br><span class="p-small">' + esc(x.paidWhen) + '</span></span></div>';
        }).join('') + '</div>';
    }

    return '<div class="p-head"><div><div class="p-shop">Kheral Impourium</div><div class="p-shopsub">Tyre Stock &amp; Sales</div></div>' +
      '<div class="p-doc"><div class="p-doctitle">' + esc(title) + '</div><div>' + esc(subtitle) + '</div></div></div>' + body +
      '<p class="p-small" style="margin-top:16pt">Printed ' + esc(fmt(new Date().toISOString())) + ' • All amounts in NPR</p>';
  }

  /* ---------- render (keeps focus and caret across re-renders) ---------- */
  var focusAfterRender = null;

  function render() {
    var active = document.activeElement;
    var activeId = active && active.id && appEl.contains(active) ? active.id : null;
    var selStart = null, selEnd = null;
    if (activeId) { try { selStart = active.selectionStart; selEnd = active.selectionEnd; } catch (e) {} }
    var hadModal = !!appEl.querySelector('.overlay');

    var main = state.tab === 'stock' ? viewStock() : state.tab === 'add' ? viewAdd() : state.tab === 'sell' ? viewSell() : viewPayments();
    appEl.innerHTML = viewHeader() + '<main class="wrap main">' + main + '</main>' + viewModal();
    printEl.innerHTML = viewPrint();

    var target = focusAfterRender || activeId;
    focusAfterRender = null;
    if (state.modal && !hadModal) target = 'modal-primary';
    var el = target && document.getElementById(target);
    if (el) {
      el.focus({ preventScroll: true });
      if (target === activeId && selStart != null) { try { el.setSelectionRange(selStart, selEnd); } catch (e) {} }
    }
  }

  /* ---------- events ---------- */
  var actions = {
    tab: function (d) { setState({ tab: d.v }); window.scrollTo(0, 0); },
    filter: function (d) { setState({ filter: d.v }); },
    pFilter: function (d) { setState({ pFilter: d.v }); },
    inc: function (d) { adjust(d.id, 1); },
    dec: function (d) { adjust(d.id, -1); },
    askDelete: function (d) { askDelete(d.id); },
    confirmDelete: confirmDelete,
    closeModal: function () { setState({ modal: null, mErr: '' }); },
    printStock: function () { doPrint({ kind: 'stock' }); },
    printPayments: function () { doPrint({ kind: 'payments' }); },
    printBill: function (d) { doPrint({ kind: 'bill', saleId: d.id }); },
    printLast: function () { if (state.lastSaleId) doPrint({ kind: 'bill', saleId: state.lastSaleId }); },
    printStatement: function (d) { doPrint({ kind: 'statement', key: d.key }); },
    mode: function (d) { setState({ mode: d.v, sellErr: '' }); },
    addLine: addLine,
    removeLine: function (d) { setState({ bItems: state.bItems.filter(function (x) { return x.id !== d.id; }) }); },
    payStatus: function (d) { setState(d.v === 'due' ? { payStatus: 'due', payMethod: '', sellErr: '' } : { payStatus: 'paid', sellErr: '' }); },
    payMethod: function (d) { setState(d.v === 'online' ? { payMethod: 'online', payAt: nowLocal(), sellErr: '' } : { payMethod: 'cash', sellErr: '' }); },
    saveSale: saveSale,
    markPaid: function (d) {
      var x = state.sales.find(function (y) { return y.id === d.id; });
      if (x) openSettle([x.id], 'Mark ' + x.billNo + ' paid');
    },
    settleAll: function (d) {
      var g = ledgerOf(totals().due).groups[d.key];
      if (g) openSettle(g.list.map(function (x) { return x.id; }), 'Settle all dues — ' + g.customer);
    },
    mMethod: function (d) { setState({ mMethod: d.v }); },
    confirmSettle: confirmSettle,
    overlay: function (d, e) { if (e.target.classList.contains('overlay')) setState({ modal: null, mErr: '' }); }
  };

  appEl.addEventListener('click', function (e) {
    var el = e.target.closest('[data-action]');
    if (!el || !appEl.contains(el) || el.disabled) return;
    var fn = actions[el.dataset.action];
    if (fn) fn(el.dataset, e);
  });

  appEl.addEventListener('input', function (e) {
    var name = e.target.dataset && e.target.dataset.bind;
    if (!name) return;
    state[name] = e.target.value;
    // Only re-render for fields that drive live output (search results, price calculators).
    // Re-rendering the others would close their datalist suggestions while typing.
    if (LIVE_FIELDS[name]) render();
  });

  var LIVE_FIELDS = { q: 1, hq: 1, pq: 1, sPrice: 1, sDisc: 1, bDisc: 1 };

  appEl.addEventListener('submit', function (e) {
    if (e.target.id === 'add-form') { e.preventDefault(); addStock(); }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.modal) setState({ modal: null, mErr: '' });
  });

  /* ---------- boot ---------- */
  (function init() {
    var ok = true;
    try { localStorage.setItem('__ki_test', '1'); localStorage.removeItem('__ki_test'); } catch (e) { ok = false; }
    state.storageOk = ok;
    state.stock = load(KEYS.stock, []);
    state.sales = load(KEYS.sales, []);
    state.billNo = load(KEYS.billNo, 0);
    render();
  })();
})();
