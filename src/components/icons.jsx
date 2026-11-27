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

export function EyeIcon() {
  return (
    <svg width="18" height="18" strokeWidth="2" strokeLinejoin="round" {...base}>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function EyeOffIcon() {
  return (
    <svg width="18" height="18" strokeWidth="2" strokeLinejoin="round" {...base}>
      <path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.4 3.3M6.6 6.6C3.6 8.4 2 12 2 12s3.5 7 10 7c1.9 0 3.6-.6 5-1.5" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /><path d="M3 3l18 18" />
    </svg>
  );
}

export function LockIcon() {
  return (
    <svg width="18" height="18" strokeWidth="2" strokeLinejoin="round" {...base}>
      <rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

export function UserIcon() {
  return (
    <svg width="18" height="18" strokeWidth="2" strokeLinejoin="round" {...base}>
      <circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
    </svg>
  );
}

export function LogoutIcon() {
  return (
    <svg width="18" height="18" strokeWidth="2" strokeLinejoin="round" {...base}>
      <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" /><path d="M10 17l-5-5 5-5" /><path d="M5 12h11" />
    </svg>
  );
}

function I({ d, size = 18, children }) {
  return (
    <svg width={size} height={size} strokeWidth="2" strokeLinejoin="round" {...base}>
      {d ? <path d={d} /> : children}
    </svg>
  );
}
export const HomeIcon = () => <I><path d="M3 11l9-7 9 7" /><path d="M5 10v10h14V10" /><path d="M10 20v-6h4v6" /></I>;
export const BoxIcon = () => <I><path d="M3 7l9-4 9 4-9 4-9-4z" /><path d="M3 7v10l9 4 9-4V7" /><path d="M12 11v10" /></I>;
export const CartIcon = () => <I><circle cx="9" cy="20" r="1.5" /><circle cx="18" cy="20" r="1.5" /><path d="M2 3h3l2.5 12h12l2-8H6.2" /></I>;
export const TruckIcon = () => <I><path d="M2 6h12v10H2z" /><path d="M14 9h4l3 3v4h-7" /><circle cx="6" cy="18" r="2" /><circle cx="17" cy="18" r="2" /></I>;
export const UsersIcon = () => <I><circle cx="9" cy="8" r="3.5" /><path d="M2 20c0-3.5 3-6 7-6s7 2.5 7 6" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7" /><path d="M18 14c2.4.7 4 2.9 4 6" /></I>;
export const WalletIcon = () => <I><rect x="2" y="6" width="20" height="14" rx="2" /><path d="M2 10h20" /><path d="M6 3h12" /><circle cx="17" cy="15" r="1" /></I>;
export const ReceiptIcon = () => <I><path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z" /><path d="M9 8h6M9 12h6" /></I>;
export const ChartIcon = () => <I><path d="M3 21h18" /><path d="M6 17v-5M11 17V7M16 17v-8M21 17V4" /></I>;
export const DatabaseIcon = () => <I><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5" /><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" /></I>;
export const ShieldIcon = () => <I><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /></I>;
export const GearIcon = () => <I><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1" /></I>;
export const MenuIcon = () => <I d="M3 6h18M3 12h18M3 18h18" />;
export const AlertIcon = () => <I><path d="M12 3l10 18H2z" /><path d="M12 10v5M12 18v.5" /></I>;
export const EditIcon = () => <I><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M14 6l4 4" /></I>;
export const ListIcon = () => <I d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />;
export const DownloadIcon = () => <I><path d="M12 3v12" /><path d="M7 10l5 5 5-5" /><path d="M4 21h16" /></I>;
export const UploadIcon = () => <I><path d="M12 21V9" /><path d="M7 14l5-5 5 5" /><path d="M4 3h16" /></I>;
export const ReturnIcon = () => <I><path d="M9 14L4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 0 10h-3" /></I>;
