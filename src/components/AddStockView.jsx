import { useRef, useState } from 'react';
import { DataList, Msg } from './ui.jsx';
import { PlusIcon } from './icons.jsx';
import { clean, uniq } from '../lib/utils.js';

const COMMON_BRANDS = ['MRF', 'CEAT', 'Apollo', 'TVS', 'JK Tyre', 'Bridgestone', 'Michelin', 'Yokohama'];
const EMPTY = { size: '', brand: '', rack: '', qty: '' };

export default function AddStockView({ stock, onAdd, onNavigate }) {
  const [form, setForm] = useState(EMPTY);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const sizeRef = useRef(null);

  const brandOptions = uniq(stock.map((t) => t.brand).concat(COMMON_BRANDS));
  const rackOptions = uniq(stock.map((t) => t.rack));
  const bind = (k) => ({ value: form[k], onChange: (e) => setForm((f) => ({ ...f, [k]: e.target.value })) });

  function handleSubmit(e) {
    e.preventDefault();
    const size = clean(form.size), brand = clean(form.brand), rack = clean(form.rack);
    const qty = parseInt(form.qty, 10);
    const fail = (m) => { setErr(m); setOk(''); };
    if (!size) return fail('Enter the tyre size (e.g. 100/80-12).');
    if (!rack) return fail('Enter the rack number or location (e.g. 2 Back).');
    if (!(qty >= 1)) return fail('Enter a stock quantity of 1 or more.');
    setOk(onAdd({ size, brand, rack, qty }));
    setErr('');
    setForm(EMPTY);
    sizeRef.current?.focus();
  }

  return (
    <section className="stack" aria-labelledby="add-h" style={{ maxWidth: 760 }}>
      <div className="stack-sm">
        <h1 id="add-h" className="h sec-title">Add Stock</h1>
        <p className="muted">Same size, brand and rack as an existing entry? The quantity is added to that entry instead of creating a duplicate.</p>
      </div>
      <form className="card pad stack" noValidate onSubmit={handleSubmit}>
        <div className="form-grid">
          <div className="field">
            <label className="label" htmlFor="a-size">Tyre Size <span className="req">*</span></label>
            <input id="a-size" ref={sizeRef} className="input" placeholder="e.g. 100/80-12" {...bind('size')} />
          </div>
          <div className="field">
            <label className="label" htmlFor="a-brand">Brand (optional)</label>
            <input id="a-brand" className="input" placeholder="e.g. MRF" list="ki-brands" {...bind('brand')} />
          </div>
          <div className="field">
            <label className="label" htmlFor="a-rack">Rack Number / Location <span className="req">*</span></label>
            <input id="a-rack" className="input" placeholder="e.g. 2 Back" list="ki-racks" {...bind('rack')} />
          </div>
          <div className="field">
            <label className="label" htmlFor="a-qty">Stock Quantity <span className="req">*</span></label>
            <input id="a-qty" className="input" type="number" min="1" step="1" inputMode="numeric" placeholder="e.g. 3" {...bind('qty')} />
          </div>
        </div>
        <DataList id="ki-brands" options={brandOptions} />
        <DataList id="ki-racks" options={rackOptions} />
        <Msg cls="err-msg" text={err} role="alert" />
        {!err && <Msg cls="ok-msg" text={ok} role="status" />}
        <div className="row">
          <button type="submit" className="btn btn-amber"><PlusIcon />Add to Stock</button>
          <button type="button" className="btn btn-ghost" onClick={() => onNavigate('stock')}>View Stock</button>
        </div>
      </form>
    </section>
  );
}
