import { useState } from 'react';
import { DataList, Msg, SearchBox, Seg, Stat } from './ui.jsx';
import { XIcon } from './icons.jsx';
import SaleActions from './SaleActions.jsx';
import {
  bills, clean, matchSale, money, nowLocal, num, pct, sortStock, sum, tokensOf, totals, tyreLabel, uid, uniq, viewSale
} from '../lib/utils.js';

const EMPTY_FORM = {
  sName: '', sPrice: '', sDisc: '',
  bName: '', bQty: '4', bPrice: '', bItems: [], bDisc: '',
  customer: '', payStatus: '', payMethod: '', payAt: ''
};

function SaleForm({ stock, sales, onSave, onPrintBill }) {
  const [mode, setMode] = useState('single');
  const [f, setF] = useState(EMPTY_FORM);
  const [bErr, setBErr] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [lastSaleId, setLastSaleId] = useState(null);

  const set = (patch) => setF((prev) => ({ ...prev, ...patch }));
  const bind = (k) => ({ value: f[k], onChange: (e) => set({ [k]: e.target.value }) });

  const tyreOptions = uniq(sortStock(stock).map(tyreLabel));
  const customerOptions = uniq(sales.map((x) => x.customer));

  function addLine() {
    const name = clean(f.bName), qty = parseInt(f.bQty, 10), unit = num(f.bPrice);
    if (!name) return setBErr('Enter the tyre name or size for this line.');
    if (!(qty >= 1)) return setBErr('Enter a quantity of 1 or more.');
    if (!(unit > 0)) return setBErr('Enter the unit price in NPR.');
    set({ bItems: [...f.bItems, { id: uid(), name, qty, unit }], bName: '', bPrice: '' });
    setBErr('');
  }

  function save() {
    const fail = (m) => { setErr(m); setMsg(''); };
    let items, discountPct;
    if (mode === 'single') {
      const name = clean(f.sName), price = num(f.sPrice);
      if (!name) return fail('Enter the product name or tyre size.');
      if (!(price > 0)) return fail('Enter the original price in NPR.');
      items = [{ name, qty: 1, unit: price }];
      discountPct = pct(f.sDisc);
    } else {
      if (!f.bItems.length) return fail('Add at least one tyre line to the bulk order.');
      items = f.bItems.map(({ name, qty, unit }) => ({ name, qty, unit }));
      discountPct = pct(f.bDisc);
    }
    const customer = clean(f.customer);
    if (!customer) return fail('Enter the customer name.');
    if (!f.payStatus) return fail('Choose a payment status: Paid or Not Paid (Due).');
    if (f.payStatus === 'paid' && !f.payMethod) return fail('Choose how it was paid: Cash or Online / Bank.');
    let paidAt = null;
    if (f.payStatus === 'paid') {
      if (f.payMethod === 'online') {
        const d = new Date(f.payAt);
        if (!f.payAt || Number.isNaN(d.getTime())) return fail('Set the online / bank payment date and time.');
        paidAt = d.toISOString();
      } else {
        paidAt = new Date().toISOString();
      }
    }
    const sale = onSave({
      type: mode, items, discountPct, customer,
      status: f.payStatus, method: f.payStatus === 'paid' ? f.payMethod : null, paidAt
    });
    const statusText = sale.status === 'due' ? 'Not Paid (Due)' : (sale.method === 'cash' ? 'Paid by Cash' : 'Paid Online / Bank');
    setF(EMPTY_FORM);
    setErr('');
    setBErr('');
    setLastSaleId(sale.id);
    setMsg(sale.billNo + ' saved for ' + customer + ' — ' + money(sale.total) + ' (' + statusText + '). Stock was not changed.');
  }

  const isPaid = f.payStatus === 'paid', isDue = f.payStatus === 'due';

  let top;
  if (mode === 'single') {
    const sp = num(f.sPrice), sd = pct(f.sDisc), discAmt = Math.round(sp * sd) / 100;
    top = (
      <div className="stack-sm">
        <div className="field">
          <label className="label" htmlFor="s-name">Product Name / Tyre Size</label>
          <input id="s-name" className="input" list="ki-tyres" autoComplete="off" placeholder="e.g. 100/80-12 MRF" {...bind('sName')} />
        </div>
        <div className="form-grid">
          <div className="field">
            <label className="label" htmlFor="s-price">Original Price (NPR)</label>
            <input id="s-price" className="input" type="number" min="0" step="any" inputMode="decimal" placeholder="e.g. 1200" {...bind('sPrice')} />
          </div>
          <div className="field">
            <label className="label" htmlFor="s-disc">Discount %</label>
            <input id="s-disc" className="input" type="number" min="0" max="100" step="any" inputMode="decimal" placeholder="e.g. 15" {...bind('sDisc')} />
          </div>
        </div>
        <div className="calc" aria-live="polite">
          <div className="calc-row"><span>Original price</span><span>{money(sp)}</span></div>
          <div className="calc-row"><span>Discount ({sd}%)</span><span>− {money(discAmt)}</span></div>
          <div className="calc-total"><span>Final price</span><span className="calc-big h">{money(sp - discAmt)}</span></div>
        </div>
      </div>
    );
  } else {
    const sub = f.bItems.reduce((a, i) => a + i.qty * i.unit, 0), bd = pct(f.bDisc);
    const discAmt = Math.round(sub * bd) / 100;
    const units = f.bItems.reduce((a, i) => a + i.qty, 0);
    top = (
      <div className="stack-sm">
        <div className="line-add">
          <div className="field">
            <label className="label" htmlFor="b-name">Tyre Name</label>
            <input id="b-name" className="input" list="ki-tyres" autoComplete="off" placeholder="e.g. 90/90-12 CEAT" {...bind('bName')} />
          </div>
          <div className="field">
            <label className="label" htmlFor="b-qty">Quantity</label>
            <input id="b-qty" className="input" type="number" min="1" step="1" inputMode="numeric" {...bind('bQty')} />
          </div>
          <div className="field">
            <label className="label" htmlFor="b-price">Unit Price (NPR)</label>
            <input id="b-price" className="input" type="number" min="0" step="any" inputMode="decimal" placeholder="e.g. 1500" {...bind('bPrice')} />
          </div>
          <button type="button" className="btn" onClick={addLine}>Add Item</button>
        </div>
        <Msg cls="err-msg" text={bErr} role="alert" />
        {f.bItems.length ? (
          <div className="lines">
            {f.bItems.map((i, idx) => (
              <div key={i.id} className="line">
                <span className="muted">{idx + 1}</span>
                <span><strong>{i.name}</strong><br /><span className="muted sm">{i.qty} × {money(i.unit)}</span></span>
                <span className="num"><strong>{money(i.qty * i.unit)}</strong></span>
                <button type="button" className="icon-btn" aria-label={'Remove ' + i.name} onClick={() => set({ bItems: f.bItems.filter((x) => x.id !== i.id) })}>
                  <XIcon />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="note">No items yet. Add each tyre line with its quantity and unit price.</p>
        )}
        {f.bItems.length > 0 && units < 3 && (
          <p className="note">Bulk orders are usually 3 or more tyres. This order has {units} so far.</p>
        )}
        <div className="field">
          <label className="label" htmlFor="b-disc">Bulk Discount %</label>
          <input id="b-disc" className="input" type="number" min="0" max="100" step="any" inputMode="decimal" placeholder="e.g. 10" {...bind('bDisc')} />
        </div>
        <div className="calc" aria-live="polite">
          <div className="calc-row"><span>Subtotal ({units} tyres)</span><span>{money(sub)}</span></div>
          <div className="calc-row"><span>Bulk discount ({bd}%)</span><span>− {money(discAmt)}</span></div>
          <div className="calc-total"><span>Order total</span><span className="calc-big h">{money(sub - discAmt)}</span></div>
        </div>
      </div>
    );
  }

  return (
    <div className="card pad stack sell-form">
      <Seg
        label="Sale type"
        value={mode}
        onChange={(v) => { setMode(v); setErr(''); }}
        options={[['single', 'Single Sale'], ['bulk', 'Bulk Order (3+)']]}
      />
      <DataList id="ki-tyres" options={tyreOptions} />
      {top}
      <div className="field">
        <label className="label" htmlFor="c-name">Customer Name</label>
        <input id="c-name" className="input" list="ki-customers" autoComplete="off" placeholder="e.g. Ram Bahadur" {...bind('customer')} />
        <DataList id="ki-customers" options={customerOptions} />
      </div>
      <div className="field">
        <span className="label" id="pay-l">Payment Status</span>
        <Seg
          labelledBy="pay-l"
          value={f.payStatus}
          onChange={(v) => { set(v === 'due' ? { payStatus: 'due', payMethod: '' } : { payStatus: 'paid' }); setErr(''); }}
          options={[['paid', 'Paid', 'seg-paid'], ['due', 'Not Paid (Due)', 'seg-due']]}
        />
      </div>
      {isPaid && (
        <div className="field">
          <span className="label" id="meth-l">Payment Method</span>
          <Seg
            labelledBy="meth-l"
            value={f.payMethod}
            onChange={(v) => { set(v === 'online' ? { payMethod: 'online', payAt: nowLocal() } : { payMethod: 'cash' }); setErr(''); }}
            options={[['cash', 'Cash'], ['online', 'Online / Bank']]}
          />
        </div>
      )}
      {isPaid && f.payMethod === 'online' && (
        <div className="field">
          <label className="label" htmlFor="pay-at">Online / Bank payment date &amp; time</label>
          <input id="pay-at" className="input" type="datetime-local" {...bind('payAt')} />
        </div>
      )}
      {isDue && <p className="note">Saved as unpaid. Use Mark Paid on the record to settle it later.</p>}
      <Msg cls="err-msg" text={err} role="alert" />
      {msg && !err && (
        <div className="ok-msg stack-sm" role="status">
          <span>{msg}</span>
          <div className="row">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => lastSaleId && onPrintBill(lastSaleId)}>Print this bill</button>
          </div>
        </div>
      )}
      <button type="button" className="btn btn-amber btn-wide" onClick={save}>Save Sale</button>
    </div>
  );
}

function SalesHistory({ sales, onMarkPaid, onPrintBill }) {
  const [hq, setHq] = useState('');
  const T = totals(sales);
  const tokens = tokensOf(hq);
  const rows = sales.filter((x) => matchSale(x, tokens)).map(viewSale);

  return (
    <div className="stack sell-hist">
      <div className="sec-head">
        <h2 className="h sub-title">Sales History</h2>
        <span className="muted sm">{bills(sales.length)} saved</span>
      </div>
      <div className="stats">
        <Stat cls="stat-cash" k="Paid (Cash)" v={money(sum(T.cash))} n={bills(T.cash.length)} />
        <Stat cls="stat-online" k="Paid (Online / Bank)" v={money(sum(T.online))} n={bills(T.online.length)} />
        <Stat cls="stat-due" k="Not Paid (Due)" v={money(sum(T.due))} n={bills(T.due.length)} />
      </div>
      <SearchBox id="h-search" value={hq} onChange={setHq} placeholder="Search customer, bill no. or tyre" label="Search sales history" />
      {rows.length === 0 && (
        <div className="card empty">
          <p className="muted">{sales.length === 0 ? 'No sales recorded yet.' : 'No sales match this search.'}</p>
        </div>
      )}
      <div className="hist-list">
        {rows.map((x) => (
          <article key={x.id} className="card sale">
            <div className="sale-top">
              <div>
                <div><strong>{x.customer}</strong> <span className="muted sm">• {x.billNo} • {x.typeLabel}</span></div>
                <div className="muted sm">{x.when}</div>
              </div>
              <div>
                <div className="sale-total h">{x.total}</div>
                <div className="muted sm" style={{ textAlign: 'right' }}>{x.discText}</div>
              </div>
            </div>
            <p className="sale-items">{x.itemsText}</p>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div className="row">
                <span className={x.statusCls}>{x.statusLabel}</span>
                <span className="muted sm">{x.paidWhen}</span>
              </div>
              <div className="row"><SaleActions sale={x} onMarkPaid={onMarkPaid} onPrintBill={onPrintBill} /></div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

export default function SellView({ stock, sales, onSave, onMarkPaid, onPrintBill }) {
  return (
    <section className="stack" aria-labelledby="sell-h">
      <div className="stack-sm">
        <h1 id="sell-h" className="h sec-title">Sell, Discount &amp; Bulk Orders</h1>
        <p className="muted">Recording a sale does not change stock. Adjust stock by hand in the Stock section when needed.</p>
      </div>
      <div className="sell-layout">
        <SaleForm stock={stock} sales={sales} onSave={onSave} onPrintBill={onPrintBill} />
        <SalesHistory sales={sales} onMarkPaid={onMarkPaid} onPrintBill={onPrintBill} />
      </div>
    </section>
  );
}
