import { SearchIcon } from './icons.jsx';
import { segCls } from '../lib/utils.js';

export function Stat({ cls, k, v, n }) {
  return (
    <div className={'card stat' + (cls ? ' ' + cls : '')}>
      <div className="stat-k">{k}</div>
      <div className="stat-v h">{v}</div>
      {n != null && <div className="stat-n">{n}</div>}
    </div>
  );
}

export function Msg({ cls, text, role }) {
  return text ? <p className={cls} role={role}>{text}</p> : null;
}

export function SearchBox({ id, value, onChange, placeholder, label, style }) {
  return (
    <div className="search" style={style}>
      <SearchIcon />
      <input
        id={id}
        className="input"
        type="search"
        autoComplete="off"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/* options: [[value, label, count], ...] */
export function Chips({ options, value, onChange, label }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map(([v, text, count]) => {
        const on = value === v;
        return (
          <button key={v} type="button" className={'chip' + (on ? ' chip-on' : '')} aria-pressed={on} onClick={() => onChange(v)}>
            {text} <span className="count">{count}</span>
          </button>
        );
      })}
    </div>
  );
}

/* Segmented control. options: [[value, label, extraClass?], ...] */
export function Seg({ options, value, onChange, label, labelledBy }) {
  return (
    <div className="seg" role="group" aria-label={label} aria-labelledby={labelledBy}>
      {options.map(([v, text, extra]) => (
        <button key={v} type="button" className={segCls(value === v, extra)} aria-pressed={value === v} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function DataList({ id, options }) {
  return (
    <datalist id={id}>
      {options.map((o) => <option key={o} value={o} />)}
    </datalist>
  );
}
