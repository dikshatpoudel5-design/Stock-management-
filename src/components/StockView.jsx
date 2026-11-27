import { useState } from 'react';
import { Stat, Chips } from './ui.jsx';
import { PrintIcon, SearchIcon, TrashIcon } from './icons.jsx';
import { clean, norm, sortStock, tokensOf, tyreLabel } from '../lib/utils.js';

function readoutOf(t) {
  return tyreLabel(t) + ' is ' + (t.qty > 0 ? 'available' : 'out of stock') + ' • Rack Number: ' + t.rack + ' • Stock: ' + t.qty;
}

export default function StockView({ stock, onAdjust, onAskDelete, onPrint, onNavigate }) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');

  const tokens = tokensOf(q);
  const matched = sortStock(stock).filter((t) => {
    const hay = norm(t.size + ' ' + (t.brand || '') + ' ' + t.rack);
    const tight = hay.replace(/\s/g, '');
    return tokens.every((k) => hay.includes(k) || tight.includes(k));
  });
  const availN = matched.filter((t) => t.qty > 0).length;
  const outN = matched.length - availN;
  const shown = matched.filter((t) => filter === 'all' || (filter === 'avail' ? t.qty > 0 : t.qty <= 0));

  let readout = '';
  if (tokens.length) {
    if (matched.length === 0) readout = 'No tyre found for “' + clean(q) + '”.';
    else if (matched.length === 1) readout = readoutOf(matched[0]);
    else readout = matched.length + ' matches • ' + availN + ' available • ' + outN + ' out of stock';
  }
  const units = stock.reduce((a, t) => a + (t.qty || 0), 0);
  const out = stock.filter((t) => !(t.qty > 0)).length;

  return (
    <section className="stack" aria-labelledby="stock-h">
      <div className="sec-head">
        <div className="stack-sm">
          <h1 id="stock-h" className="h sec-title">Stock</h1>
          <p className="muted">Search by tyre size, brand or rack number. Adjust quantities by hand with −1 / +1.</p>
        </div>
        <button type="button" className="btn btn-ghost" onClick={onPrint}><PrintIcon />Print Stock Sheet</button>
      </div>

      <div className="stats">
        <Stat k="Tyre models" v={stock.length} />
        <Stat k="Units in stock" v={units} />
        <Stat k="Out of stock" v={out} />
      </div>

      <div className="card pad stack-sm">
        <label className="label" htmlFor="ki-search">Search stock</label>
        <div className="search">
          <SearchIcon />
          <input id="ki-search" className="input" type="search" autoComplete="off" placeholder="e.g. 100/80-12, MRF, 2 Back" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Chips
          label="Filter stock"
          value={filter}
          onChange={setFilter}
          options={[['all', 'All Items', matched.length], ['avail', 'Available Only', availN], ['out', 'Out of Stock', outN]]}
        />
        {readout && <p className="readout" role="status">{readout}</p>}
      </div>

      {stock.length === 0 && (
        <div className="card empty">
          <p className="h sub-title">No tyres in stock yet</p>
          <p className="muted">Add your first tyre with its size, brand and rack number.</p>
          <button type="button" className="btn btn-amber" onClick={() => onNavigate('add')}>Add Stock</button>
        </div>
      )}
      {stock.length > 0 && shown.length === 0 && (
        <div className="card empty"><p className="muted">Nothing matches this search and filter.</p></div>
      )}

      <div className="tyre-grid">
        {shown.map((t) => {
          const ok = t.qty > 0;
          return (
            <article key={t.id} className="card tyre">
              <div className="tyre-top">
                <div>
                  <div className="h tyre-size">{t.size}</div>
                  <div className="muted sm">{t.brand || 'No brand'}</div>
                </div>
                <span className={'badge ' + (ok ? 'badge-ok' : 'badge-out')}>{ok ? 'Available' : 'Out of stock'}</span>
              </div>
              <p className="readout-line">{readoutOf(t)}</p>
              <div className="tyre-meta">
                <div><div className="k">Rack</div><div className="v">{t.rack}</div></div>
                <div><div className="k">Stock</div><div className="v-big h">{t.qty}</div></div>
              </div>
              <div className="tyre-actions">
                <button type="button" className="btn btn-ghost btn-sq" aria-label={'Decrease ' + t.size + ' stock by 1'} disabled={!ok} onClick={() => onAdjust(t.id, -1)}>−1</button>
                <button type="button" className="btn btn-ghost btn-sq" aria-label={'Increase ' + t.size + ' stock by 1'} onClick={() => onAdjust(t.id, 1)}>+1</button>
                <button type="button" className="btn btn-ghost btn-sm btn-del" aria-label={'Delete ' + t.size + ' at rack ' + t.rack} onClick={() => onAskDelete(t.id)}>
                  <TrashIcon />Delete
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
