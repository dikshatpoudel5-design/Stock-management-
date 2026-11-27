import { useMemo, useState } from 'react';
import { Chips, DataList, Empty, Field, Modal, PageHead, SearchBox, Stat, useAction, useConfirm, useShowMore } from '../components/ui.jsx';
import { EditIcon, PlusIcon, PrintIcon } from '../components/icons.jsx';
import { useData } from '../state/data.jsx';
import { useSession } from '../state/session.js';
import { usePrint } from '../print/printing.js';
import { navigate, useRoute } from '../state/router.js';
import { ADJUST_REASONS, adjustStock, createProduct, setProductArchived, updateProduct } from '../db/services.js';
import { clean, fmtDateTime, matches, money, productLabel, sumBy, tokensOf, uid, uniq } from '../lib/utils.js';

export const CATEGORIES = ['Tyre', 'Tube', 'Tubeless tyre', 'Flap', 'Rim / alloy', 'Valve / accessory', 'Service', 'Other'];
export const VEHICLE_TYPES = ['Motorcycle', 'Scooter', 'Car', 'Jeep / SUV', 'Pickup / van', 'Truck / bus', 'Tractor', 'E-rickshaw / tempo', 'Bicycle', 'Other'];
const COMMON_BRANDS = ['MRF', 'CEAT', 'Apollo', 'TVS', 'JK Tyre', 'Bridgestone', 'Michelin', 'Yokohama', 'Goodyear', 'Kenda', 'Maxxis', 'Metro'];
const MOVE_LABEL = {
  opening: 'Opening stock', purchase: 'Purchase (stock in)', sale: 'Sale (stock out)', sale_return: 'Customer return', sale_cancel: 'Invoice cancelled',
  sale_edit: 'Invoice edited', purchase_return: 'Returned to supplier', purchase_cancel: 'Purchase cancelled', adjustment: 'Manual adjustment'
};

export function stockState(p) {
  if (p.archived) return ['Archived', 'badge-muted'];
  if (p.qty <= 0) return ['Out of stock', 'badge-out'];
  if (p.qty <= (p.minStock || 0)) return ['Low stock', 'badge-warn'];
  return ['In stock', 'badge-ok'];
}

function readoutOf(p) {
  return productLabel(p) + ' is ' + (p.qty > 0 ? 'available' : 'out of stock') + (p.rack ? ' • Rack Number: ' + p.rack : '') + ' • Stock: ' + p.qty;
}

export function ProductsPage() {
  const { data } = useData();
  const { can } = useSession();
  const print = usePrint();
  const [q, setQ] = useState('');
  const route = useRoute();
  const [filter, setFilter] = useState(() => route.query.filter || 'all');
  const [brand, setBrand] = useState('');
  const [category, setCategory] = useState('');
  const [vehicle, setVehicle] = useState('');
  const [editing, setEditing] = useState(null);
  const [adjusting, setAdjusting] = useState(null);
  const viewCost = can('products.viewCost');

  const products = data.products;
  const toks = tokensOf(q);
  const base = useMemo(() => products
    .filter((p) => matches([p.sku, p.size, p.brand, p.name, p.rack, p.category, p.vehicleType].join(' '), toks))
    .filter((p) => (!brand || p.brand === brand) && (!category || p.category === category) && (!vehicle || p.vehicleType === vehicle))
    .sort((a, b) => String(a.size).localeCompare(String(b.size), undefined, { numeric: true }) || String(a.brand).localeCompare(String(b.brand)) || String(a.rack).localeCompare(String(b.rack), undefined, { numeric: true })),
  [products, q, brand, category, vehicle]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = base.filter((p) => !p.archived);
  const counts = {
    all: live.length,
    low: live.filter((p) => p.qty > 0 && p.qty <= p.minStock).length,
    out: live.filter((p) => p.qty <= 0).length,
    archived: base.length - live.length,
    noprice: live.filter((p) => !p.sellingPrice || (viewCost && !p.costPrice)).length
  };
  const rows = filter === 'archived' ? base.filter((p) => p.archived)
    : filter === 'noprice' ? live.filter((p) => !p.sellingPrice || (viewCost && !p.costPrice))
    : filter === 'low' ? live.filter((p) => p.qty > 0 && p.qty <= p.minStock)
      : filter === 'out' ? live.filter((p) => p.qty <= 0) : live;
  const [shown, more] = useShowMore(rows, 60);

  const active = products.filter((p) => !p.archived);
  let readout = '';
  if (toks.length) {
    if (!live.length) readout = 'No product found for “' + clean(q) + '”.';
    else if (live.length === 1) readout = readoutOf(live[0]);
    else readout = live.length + ' matches • ' + live.filter((p) => p.qty > 0).length + ' available • ' + counts.out + ' out of stock';
  }

  return (
    <section className="stack">
      <PageHead title="Inventory" sub="Every quantity change is saved as a stock movement — nothing is overwritten silently.">
        <button type="button" className="btn btn-ghost" onClick={() => print({ kind: 'stock', showCost: viewCost })}><PrintIcon />Print stock sheet</button>
        {can('products.edit') && <button type="button" className="btn btn-amber" onClick={() => setEditing({})}><PlusIcon />Add product</button>}
      </PageHead>

      <div className="stats4">
        <Stat k="Products" v={active.length} n={sumBy(active, (p) => Math.max(0, p.qty)) + ' units in stock'} />
        <Stat cls="stat-warn" k="Low stock" v={active.filter((p) => p.qty > 0 && p.qty <= p.minStock).length} n="at or below minimum" />
        <Stat cls="stat-due" k="Out of stock" v={active.filter((p) => p.qty <= 0).length} />
        {viewCost
          ? <Stat cls="stat-all" k="Stock value (cost)" v={money(sumBy(active, (p) => Math.max(0, p.qty) * (p.costPrice || 0)))} n={'Retail ' + money(sumBy(active, (p) => Math.max(0, p.qty) * (p.sellingPrice || 0)))} />
          : <Stat cls="stat-all" k="Units in stock" v={sumBy(active, (p) => Math.max(0, p.qty))} />}
      </div>

      <div className="card pad stack-sm">
        <SearchBox id="inv-search" value={q} onChange={setQ} placeholder="Search size, brand, SKU or rack (e.g. 100/80-12, MRF, 2 Back)" label="Search inventory" />
        <div className="filters">
          <select className="input" aria-label="Brand" value={brand} onChange={(e) => setBrand(e.target.value)}>
            <option value="">All brands</option>
            {uniq(products.map((p) => p.brand)).sort().map((b) => <option key={b}>{b}</option>)}
          </select>
          <select className="input" aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {uniq(products.map((p) => p.category)).sort().map((b) => <option key={b}>{b}</option>)}
          </select>
          <select className="input" aria-label="Vehicle type" value={vehicle} onChange={(e) => setVehicle(e.target.value)}>
            <option value="">All vehicles</option>
            {uniq(products.map((p) => p.vehicleType)).sort().map((b) => <option key={b}>{b}</option>)}
          </select>
        </div>
        <Chips label="Stock filter" value={filter} onChange={setFilter}
          options={[['all', 'All items', counts.all], ['low', 'Low stock', counts.low], ['out', 'Out of stock', counts.out], ['noprice', 'Price missing', counts.noprice], ['archived', 'Archived', counts.archived]]} />
        {readout && <p className="readout" role="status">{readout}</p>}
      </div>

      {products.length === 0 ? (
        <Empty title="No products yet" action={can('products.edit') && <button type="button" className="btn btn-amber" onClick={() => setEditing({})}><PlusIcon />Add your first product</button>}>
          Add each tyre with its size, brand, rack and prices. Opening stock is recorded as the first stock movement.
        </Empty>
      ) : rows.length === 0 ? <Empty>Nothing matches this search and filter.</Empty> : (
        <div className="tbl-wrap">
          <table className="rtable">
            <thead><tr><th>SKU</th><th>Product</th><th>Rack</th><th className="num">Stock</th><th className="num">Selling</th>{viewCost && <th className="num">Cost</th>}<th>Status</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>
              {shown.map((p) => {
                const [label, cls] = stockState(p);
                return (
                  <tr key={p.id}>
                    <td data-label="SKU" className="mono">{p.sku}</td>
                    <td data-label="Product"><a href={'#/products/' + p.id} className="strong-link"><span className="h tyre-size-sm">{p.size || p.name}</span> {p.brand}</a>
                      <div className="muted sm">{[p.size && p.name, p.category, p.vehicleType].filter(Boolean).join(' • ')}</div></td>
                    <td data-label="Rack">{p.rack || '—'}</td>
                    <td data-label="Stock" className="num"><strong className="qty">{p.qty}</strong> <span className="muted sm">/ min {p.minStock}</span></td>
                    <td data-label="Selling" className="num">{p.sellingPrice ? money(p.sellingPrice) : <span className="warn-text">Not set</span>}</td>
                    {viewCost && <td data-label="Cost" className="num">{p.costPrice ? money(p.costPrice) : <span className="warn-text">Not set</span>}</td>}
                    <td data-label="Status"><span className={'badge ' + cls}>{label}</span></td>
                    <td className="actions">
                      {can('stock.adjust') && !p.archived && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdjusting(p)}>Adjust</button>}
                      <a className="btn btn-ghost btn-sm" href={'#/products/' + p.id}>View</a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {more}
      {editing && <ProductForm product={editing.id ? editing : null} onClose={() => setEditing(null)} />}
      {adjusting && <AdjustModal product={adjusting} onClose={() => setAdjusting(null)} />}
    </section>
  );
}

export function ProductForm({ product, onClose, onSaved }) {
  const { data } = useData();
  const { user, can } = useSession();
  const [act, busy] = useAction();
  const [submitId] = useState(uid);
  const [f, setF] = useState(() => product ? { ...product, costPrice: product.costPrice || '', sellingPrice: product.sellingPrice || '' }
    : { size: '', brand: '', name: '', category: 'Tyre', vehicleType: '', sku: '', rack: '', costPrice: '', sellingPrice: '', minStock: String(data.settings.defaultMinStock ?? 2), openingQty: '', supplierId: '', warranty: '', notes: '' });
  const bind = (k) => ({ value: f[k] ?? '', onChange: (e) => setF((x) => ({ ...x, [k]: e.target.value })) });
  const viewCost = can('products.viewCost');
  const below = Number(f.sellingPrice) > 0 && Number(f.costPrice) > 0 && Number(f.sellingPrice) < Number(f.costPrice);

  async function save(e) {
    e.preventDefault();
    const r = product
      ? await act(updateProduct, [user, product.id, f], 'Product updated.')
      : await act(createProduct, [user, { ...f, submitId }], (p) => 'Added ' + p.sku + ' ' + productLabel(p) + '.');
    if (r) { onSaved?.(r); onClose(); }
  }

  return (
    <Modal wide title={product ? 'Edit ' + product.sku : 'Add product'} onClose={onClose}
      footer={<><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="submit" form="product-form" className="btn btn-amber" disabled={busy}>{busy ? 'Saving…' : 'Save product'}</button></>}>
      <form id="product-form" className="stack-sm" onSubmit={save} noValidate>
        <div className="form-grid3">
          <Field label="Tyre size" id="p-size" hint="e.g. 100/80-17, 185/65 R15"><input id="p-size" className="input" autoFocus {...bind('size')} /></Field>
          <Field label="Brand" id="p-brand"><input id="p-brand" className="input" list="dl-brands" {...bind('brand')} /></Field>
          <Field label="Product name / pattern" id="p-name" hint="e.g. Zapper FY, tube type"><input id="p-name" className="input" {...bind('name')} /></Field>
          <Field label="Category" id="p-cat"><input id="p-cat" className="input" list="dl-cats" {...bind('category')} /></Field>
          <Field label="Vehicle type" id="p-veh"><input id="p-veh" className="input" list="dl-veh" {...bind('vehicleType')} /></Field>
          <Field label="SKU / product code" id="p-sku" hint={product ? '' : 'Leave blank to auto-number'}><input id="p-sku" className="input" {...bind('sku')} /></Field>
          <Field label="Rack / location" id="p-rack"><input id="p-rack" className="input" list="dl-racks" {...bind('rack')} /></Field>
          {viewCost && <Field label="Purchase price (Rs.)" id="p-cost" hint={product ? 'Updated automatically (average) by purchases' : ''}><input id="p-cost" className="input" type="number" min="0" step="any" inputMode="decimal" {...bind('costPrice')} /></Field>}
          <Field label="Selling price (Rs.)" id="p-sell"><input id="p-sell" className="input" type="number" min="0" step="any" inputMode="decimal" {...bind('sellingPrice')} /></Field>
          <Field label="Minimum stock level" id="p-min" hint="Low-stock alert at or below this"><input id="p-min" className="input" type="number" min="0" step="1" inputMode="numeric" {...bind('minStock')} /></Field>
          {!product && <Field label="Opening stock (qty)" id="p-open" hint="Stock already in the shop"><input id="p-open" className="input" type="number" min="0" step="1" inputMode="numeric" {...bind('openingQty')} /></Field>}
          <Field label="Supplier" id="p-sup">
            <select id="p-sup" className="input" {...bind('supplierId')}>
              <option value="">—</option>
              {data.suppliers.filter((s) => !s.archived || s.id === f.supplierId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Warranty" id="p-war" hint="e.g. 1 year manufacturing defect"><input id="p-war" className="input" {...bind('warranty')} /></Field>
        </div>
        <Field label="Notes" id="p-notes"><textarea id="p-notes" className="input textarea" rows="2" {...bind('notes')} /></Field>
        {below && <p className="warn-msg">Selling price is below purchase price.</p>}
        <DataList id="dl-brands" options={uniq(data.products.map((p) => p.brand).concat(COMMON_BRANDS))} />
        <DataList id="dl-cats" options={uniq(data.products.map((p) => p.category).concat(CATEGORIES))} />
        <DataList id="dl-veh" options={uniq(data.products.map((p) => p.vehicleType).concat(VEHICLE_TYPES))} />
        <DataList id="dl-racks" options={uniq(data.products.map((p) => p.rack))} />
      </form>
    </Modal>
  );
}

export function AdjustModal({ product, onClose }) {
  const { user } = useSession();
  const [act, busy] = useAction();
  const [submitId] = useState(uid);
  const [dir, setDir] = useState('out');
  const [qty, setQty] = useState('1');
  const [reason, setReason] = useState('Count correction');
  const [note, setNote] = useState('');
  const n = parseInt(qty, 10) || 0;
  const change = dir === 'out' ? -n : n;

  async function save(e) {
    e.preventDefault();
    const r = await act(adjustStock, [user, { productId: product.id, qtyChange: change, reason, note, submitId }], (p) => productLabel(p) + ': stock is now ' + p.qty + '.');
    if (r) onClose();
  }
  return (
    <Modal title={'Adjust stock — ' + productLabel(product)} onClose={onClose}
      footer={<><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="submit" form="adj-form" className="btn btn-amber" disabled={busy || !n}>Save adjustment</button></>}>
      <form id="adj-form" className="stack-sm" onSubmit={save} noValidate>
        <p className="muted sm">For purchases use <a href="#/purchases/new">New purchase</a>; sales reduce stock automatically. Use adjustments only for counts, damage or loss.</p>
        <div className="seg" role="group" aria-label="Direction">
          <button type="button" className={'seg-btn' + (dir === 'out' ? ' seg-on seg-due' : '')} aria-pressed={dir === 'out'} onClick={() => setDir('out')}>Remove (−)</button>
          <button type="button" className={'seg-btn' + (dir === 'in' ? ' seg-on seg-paid' : '')} aria-pressed={dir === 'in'} onClick={() => setDir('in')}>Add (+)</button>
        </div>
        <div className="form-grid">
          <Field label="Quantity" id="adj-q"><input id="adj-q" className="input" type="number" min="1" step="1" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
          <Field label="Reason" id="adj-r"><select id="adj-r" className="input" value={reason} onChange={(e) => setReason(e.target.value)}>{ADJUST_REASONS.map((r) => <option key={r}>{r}</option>)}</select></Field>
        </div>
        <Field label={'Note' + (reason === 'Other' ? ' (required)' : '')} id="adj-n"><input id="adj-n" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <p className="readout">Stock {product.qty} → <strong>{product.qty + change}</strong>{product.qty + change < 0 ? ' (not allowed: below zero)' : ''}</p>
      </form>
    </Modal>
  );
}

export function ProductDetail({ id }) {
  const { data } = useData();
  const { user, can } = useSession();
  const confirm = useConfirm();
  const [act] = useAction();
  const [editing, setEditing] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const p = data.products.find((x) => x.id === id);
  const moves = useMemo(() => data.stockMovements.filter((m) => m.productId === id), [data.stockMovements, id]);
  const [shown, more] = useShowMore(moves, 40);
  if (!p) return <Empty title="Product not found"><a href="#/products">Back to inventory</a></Empty>;
  const [label, cls] = stockState(p);
  const sup = data.suppliers.find((s) => s.id === p.supplierId);
  const viewCost = can('products.viewCost');
  const sold = data.sales.filter((s) => s.status !== 'cancelled').reduce((a, s) => a + s.items.filter((i) => i.productId === id).reduce((x, i) => x + i.qty, 0), 0);

  async function toggleArchive() {
    const ok = await confirm({
      title: p.archived ? 'Restore this product?' : 'Archive this product?',
      body: p.archived ? 'It will appear in inventory and sales again.' : 'Archived products are hidden from sales and the stock list. Their full history is kept and you can restore them at any time.',
      confirmText: p.archived ? 'Restore' : 'Archive', danger: !p.archived
    });
    if (ok) await act(setProductArchived, [user, p.id, !p.archived], p.archived ? 'Product restored.' : 'Product archived.');
  }

  return (
    <section className="stack">
      <a href="#/products" className="back">← Inventory</a>
      <PageHead title={productLabel(p)} sub={p.sku + (p.rack ? ' • Rack ' + p.rack : '')}>
        {can('stock.adjust') && !p.archived && <button type="button" className="btn btn-ghost" onClick={() => setAdjusting(true)}>Adjust stock</button>}
        {can('purchases.create') && !p.archived && <button type="button" className="btn btn-ghost" onClick={() => navigate('/purchases/new?product=' + p.id)}>Stock in (purchase)</button>}
        {can('products.edit') && <button type="button" className="btn btn-ghost" onClick={toggleArchive}>{p.archived ? 'Restore' : 'Archive'}</button>}
        {can('products.edit') && <button type="button" className="btn" onClick={() => setEditing(true)}><EditIcon />Edit</button>}
      </PageHead>
      <div className="stats4">
        <Stat k="In stock" v={p.qty} n={<span className={'badge ' + cls}>{label}</span>} />
        <Stat k="Selling price" v={p.sellingPrice ? money(p.sellingPrice) : '—'} />
        {viewCost ? <Stat k="Purchase price (avg)" v={p.costPrice ? money(p.costPrice) : '—'} n={p.lastPurchasePrice ? 'Last bought at ' + money(p.lastPurchasePrice) : ''} /> : <Stat k="Minimum level" v={p.minStock} />}
        <Stat k="Sold (all time)" v={sold} n="units on active invoices" />
      </div>
      <div className="card pad">
        <dl className="dl">
          <div><dt>Size</dt><dd>{p.size || '—'}</dd></div>
          <div><dt>Brand</dt><dd>{p.brand || '—'}</dd></div>
          <div><dt>Name / pattern</dt><dd>{p.name || '—'}</dd></div>
          <div><dt>Category</dt><dd>{p.category || '—'}</dd></div>
          <div><dt>Vehicle type</dt><dd>{p.vehicleType || '—'}</dd></div>
          <div><dt>Minimum stock</dt><dd>{p.minStock}</dd></div>
          <div><dt>Supplier</dt><dd>{sup ? <a href={'#/suppliers/' + sup.id}>{sup.name}</a> : '—'}</dd></div>
          <div><dt>Warranty</dt><dd>{p.warranty || '—'}</dd></div>
          <div><dt>Date added</dt><dd>{fmtDateTime(p.createdAt)}</dd></div>
          {p.notes && <div><dt>Notes</dt><dd>{p.notes}</dd></div>}
        </dl>
      </div>
      <h2 className="h sub-title">Stock history</h2>
      {moves.length === 0 ? <Empty>No stock movements yet.</Empty> : (
        <div className="tbl-wrap">
          <table className="rtable">
            <thead><tr><th>When</th><th>Type</th><th className="num">Change</th><th className="num">After</th><th>Reference / note</th><th>By</th></tr></thead>
            <tbody>
              {shown.map((m) => (
                <tr key={m.id}>
                  <td data-label="When">{fmtDateTime(m.at)}</td>
                  <td data-label="Type">{MOVE_LABEL[m.type] || m.type}</td>
                  <td data-label="Change" className={'num ' + (m.qtyChange > 0 ? 'ok-text' : 'due-text')}><strong>{m.qtyChange > 0 ? '+' + m.qtyChange : m.qtyChange}</strong></td>
                  <td data-label="After" className="num">{m.qtyAfter}</td>
                  <td data-label="Reference">{m.refType === 'sale' ? <a href={'#/sales/' + m.refId}>{m.refNo}</a> : m.refType === 'purchase' ? <a href={'#/purchases/' + m.refId}>{m.refNo}</a> : m.refNo} <span className="muted sm">{m.note}</span></td>
                  <td data-label="By" className="sm">{m.userName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {more}
      {editing && <ProductForm product={p} onClose={() => setEditing(false)} />}
      {adjusting && <AdjustModal product={p} onClose={() => setAdjusting(false)} />}
    </section>
  );
}

export { MOVE_LABEL };
