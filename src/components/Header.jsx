import { Logo } from './icons.jsx';

const TABS = [['stock', 'Stock'], ['add', 'Add Stock'], ['sell', 'Sell & Bills'], ['payments', 'Payments & Dues']];

export default function Header({ tab, onTab, storageOk }) {
  return (
    <>
      <header className="top">
        <div className="wrap top-in">
          <div className="brand">
            <Logo />
            <div>
              <div className="h brand-name">Kheral Impourium</div>
              <div className="brand-sub">Tyre Stock &amp; Sales Manager</div>
            </div>
          </div>
          <nav className="tabs" aria-label="Sections">
            {TABS.map(([id, label]) => {
              const on = tab === id;
              return (
                <button key={id} type="button" id={'tab-' + id} className={'tab' + (on ? ' tab-on' : '')} aria-current={on ? 'page' : undefined} onClick={() => onTab(id)}>
                  {label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>
      {!storageOk && (
        <div className="banner">
          <div className="wrap">Browser storage is blocked in this view, so records will not survive a refresh. Open the app in a normal browser tab to keep your data.</div>
        </div>
      )}
    </>
  );
}
