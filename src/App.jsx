/* Kheral Impourium — Tyre Stock & Sales Manager (React 19).
 * All data lives in this browser's localStorage. */
import { Activity, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import Header from './components/Header.jsx';
import StockView from './components/StockView.jsx';
import AddStockView from './components/AddStockView.jsx';
import SellView from './components/SellView.jsx';
import PaymentsView from './components/PaymentsView.jsx';
import { DeleteModal, SettleModal } from './components/Modals.jsx';
import PrintDoc from './components/PrintDoc.jsx';
import { KEYS, storageAvailable, useStoredState } from './lib/storage.js';
import { ledgerOf, norm, totals, tyreLabel, uid } from './lib/utils.js';

export default function App() {
  const [storageOk] = useState(storageAvailable);
  const [stock, setStock] = useStoredState(KEYS.stock, []);
  const [sales, setSales] = useStoredState(KEYS.sales, []);
  const [billNo, setBillNo] = useStoredState(KEYS.billNo, 0);

  const [tab, setTab] = useState('stock');
  const [modal, setModal] = useState(null);
  const [printDoc, setPrintDoc] = useState(null);

  const closeModal = () => setModal(null);

  useEffect(() => {
    if (!modal) return;
    const onKey = (e) => { if (e.key === 'Escape') setModal(null); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [modal]);

  function navigate(id) {
    setTab(id);
    window.scrollTo(0, 0);
  }

  /* ---------- stock ---------- */
  function adjust(id, d) {
    setStock((prev) => prev.map((t) => (t.id === id ? { ...t, qty: Math.max(0, (t.qty || 0) + d) } : t)));
  }

  function askDelete(id) {
    const t = stock.find((x) => x.id === id);
    if (t) setModal({ kind: 'delete', id, label: tyreLabel(t) + ' • Rack ' + t.rack + ' • Stock ' + t.qty });
  }

  function confirmDelete() {
    setStock((prev) => prev.filter((t) => t.id !== modal.id));
    setModal(null);
  }

  /* Adds or merges a stock entry and returns the confirmation message. */
  function addStock({ size, brand, rack, qty }) {
    const i = stock.findIndex((t) => norm(t.size) === norm(size) && norm(t.brand) === norm(brand) && norm(t.rack) === norm(rack));
    if (i >= 0) {
      const t = stock[i];
      const nq = (t.qty || 0) + qty;
      setStock(stock.map((x, idx) => (idx === i ? { ...x, qty: nq } : x)));
      return 'Merged with existing entry: ' + tyreLabel(t) + ' at Rack ' + t.rack + ' now has ' + nq + ' in stock (+' + qty + ').';
    }
    setStock([...stock, { id: uid(), size, brand, rack, qty, addedAt: new Date().toISOString() }]);
    return 'Added ' + size + (brand ? ' ' + brand : '') + ' • Rack ' + rack + ' • Stock ' + qty + '.';
  }

  /* ---------- sales ---------- */
  function recordSale({ type, items, discountPct, customer, status, method, paidAt }) {
    const subtotal = items.reduce((a, i) => a + i.qty * i.unit, 0);
    const discount = Math.round(subtotal * discountPct) / 100;
    const total = Math.round((subtotal - discount) * 100) / 100;
    const n = (Number(billNo) || 0) + 1;
    const sale = {
      id: uid(), billNo: 'KI-' + String(n).padStart(4, '0'), date: new Date().toISOString(), customer, type,
      items, discountPct, subtotal, discount, total, status, method, paidAt
    };
    setBillNo(n);
    setSales((prev) => [sale, ...prev]);
    return sale;
  }

  function openSettle(ids, title) {
    const amount = sales.filter((x) => ids.includes(x.id) && x.status === 'due').reduce((a, x) => a + x.total, 0);
    setModal({ kind: 'settle', ids, title, amount });
  }

  function markPaid(id) {
    const x = sales.find((y) => y.id === id);
    if (x) openSettle([x.id], 'Mark ' + x.billNo + ' paid');
  }

  function settleAll(key) {
    const g = ledgerOf(totals(sales).due).groups[key];
    if (g) openSettle(g.list.map((x) => x.id), 'Settle all dues — ' + g.customer);
  }

  function confirmSettle(method, paidAt) {
    const ids = modal.ids;
    setSales((prev) => prev.map((x) => (ids.includes(x.id) && x.status === 'due' ? { ...x, status: 'paid', method, paidAt } : x)));
    setModal(null);
  }

  /* ---------- printing ---------- */
  function print(doc) {
    flushSync(() => setPrintDoc(doc));
    try { window.print(); } catch { /* print unavailable */ }
  }
  const printBill = (saleId) => print({ kind: 'bill', saleId });

  return (
    <>
      <div className="app">
        <Header tab={tab} onTab={navigate} storageOk={storageOk} />
        <main className="wrap main">
          {/* Activity keeps each section's search, filters and half-filled forms when switching tabs. */}
          <Activity mode={tab === 'stock' ? 'visible' : 'hidden'}>
            <StockView stock={stock} onAdjust={adjust} onAskDelete={askDelete} onPrint={() => print({ kind: 'stock' })} onNavigate={navigate} />
          </Activity>
          <Activity mode={tab === 'add' ? 'visible' : 'hidden'}>
            <AddStockView stock={stock} onAdd={addStock} onNavigate={navigate} />
          </Activity>
          <Activity mode={tab === 'sell' ? 'visible' : 'hidden'}>
            <SellView stock={stock} sales={sales} onSave={recordSale} onMarkPaid={markPaid} onPrintBill={printBill} />
          </Activity>
          <Activity mode={tab === 'payments' ? 'visible' : 'hidden'}>
            <PaymentsView
              sales={sales}
              onMarkPaid={markPaid}
              onPrintBill={printBill}
              onSettleAll={settleAll}
              onPrintStatement={(key) => print({ kind: 'statement', key })}
              onPrint={() => print({ kind: 'payments' })}
            />
          </Activity>
        </main>
        {modal?.kind === 'delete' && <DeleteModal label={modal.label} onConfirm={confirmDelete} onClose={closeModal} />}
        {modal?.kind === 'settle' && <SettleModal title={modal.title} amount={modal.amount} onConfirm={confirmSettle} onClose={closeModal} />}
      </div>
      <div className="print-area">
        <PrintDoc doc={printDoc} stock={stock} sales={sales} />
      </div>
    </>
  );
}
