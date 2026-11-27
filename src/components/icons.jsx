const base = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', 'aria-hidden': true, viewBox: '0 0 24 24' };

export function PrintIcon() {
  return (
    <svg width="18" height="18" strokeWidth="2" strokeLinejoin="round" {...base}>
      <path d="M6 9V3h12v6" /><rect x="3" y="9" width="18" height="8" rx="2" /><path d="M6 14h12v7H6z" />
    </svg>
  );
}

export function SearchIcon() {
  return (
    <svg width="18" height="18" strokeWidth="2" {...base}>
      <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
    </svg>
  );
}

export function TrashIcon() {
  return (
    <svg width="16" height="16" strokeWidth="2" strokeLinejoin="round" {...base}>
      <path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="M6 7l1 13h10l1-13" />
    </svg>
  );
}

export function PlusIcon() {
  return (
    <svg width="18" height="18" strokeWidth="2.4" {...base}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function XIcon() {
  return (
    <svg width="16" height="16" strokeWidth="2.2" {...base}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function Logo() {
  return (
    <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">
      <circle cx="22" cy="22" r="20" fill="none" stroke="#F2B418" strokeWidth="6" />
      <circle cx="22" cy="22" r="20" fill="none" stroke="#1C1B19" strokeWidth="2" strokeDasharray="3 4" />
      <circle cx="22" cy="22" r="7" fill="#F2B418" />
      <circle cx="22" cy="22" r="2.5" fill="#1C1B19" />
    </svg>
  );
}
