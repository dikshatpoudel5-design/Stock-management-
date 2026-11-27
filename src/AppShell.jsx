/* Signed-in layout: sidebar navigation (drawer on small screens) + routed page. */
import { Component, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  AlertIcon, BoxIcon, CartIcon, ChartIcon, GearIcon, HomeIcon, ListIcon, Logo, LogoutIcon, MenuIcon,
  ReceiptIcon, ShieldIcon, TruckIcon, UsersIcon, WalletIcon, XIcon
} from './components/icons.jsx';
import { useRoute } from './state/router.js';
import { useSession } from './state/session.js';
import { useData } from './state/data.jsx';
import { useToast } from './state/toast.jsx';
import { useBackupScheduler } from './state/backupScheduler.js';
import { ROLES } from './lib/permissions.js';
import PrintDoc from './print/PrintDoc.jsx';
import { PrintCtx } from './print/printing.js';
import Dashboard from './pages/Dashboard.jsx';
import { ProductsPage, ProductDetail } from './pages/Products.jsx';
import { SalesPage, SaleDetail, SaleEditor } from './pages/Sales.jsx';
import { PurchasesPage, PurchaseDetail, PurchaseEditor } from './pages/Purchases.jsx';
import { CustomersPage, CustomerDetail, SuppliersPage, SupplierDetail } from './pages/Parties.jsx';
import PaymentsPage from './pages/Payments.jsx';
import ExpensesPage from './pages/Expenses.jsx';
import ReportsPage from './pages/Reports.jsx';
import { UsersPage, AuditPage, SettingsPage } from './pages/Admin.jsx';

const NAV = [
  ['dashboard', 'Dashboard', HomeIcon, 'dashboard.view'],
  ['sales/new', 'New Sale', CartIcon, 'sales.create'],
  ['sales', 'Invoices', ReceiptIcon, 'sales.view'],
  ['products', 'Inventory', BoxIcon, 'products.view'],
  ['purchases', 'Purchases', TruckIcon, 'purchases.view'],
  ['customers', 'Customers', UsersIcon, 'customers.view'],
  ['suppliers', 'Suppliers', TruckIcon, 'suppliers.view'],
  ['payments', 'Payments & Dues', WalletIcon, 'payments.view'],
  ['expenses', 'Expenses', ListIcon, 'expenses.view'],
  ['reports', 'Reports', ChartIcon, 'reports.view'],
  ['audit', 'Activity Log', ShieldIcon, 'audit.view'],
  ['users', 'Users', UsersIcon, 'users.manage'],
  ['settings', 'Settings', GearIcon, 'dashboard.view']
];

class Boundary extends Component {
  constructor(p) { super(p); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidUpdate(prev) { if (prev.routeKey !== this.props.routeKey && this.state.error) this.setState({ error: null }); }
  render() {
    if (this.state.error) {
      return (
        <div className="card pad stack-sm">
          <h1 className="h sub-title">This screen hit an error</h1>
          <p className="err-msg">{String(this.state.error?.message || this.state.error)}</p>
          <p className="muted sm">Your saved records are not affected. Go back to the dashboard or reload the page.</p>
          <div className="row"><a className="btn" href="#/dashboard">Dashboard</a><button type="button" className="btn btn-ghost" onClick={() => location.reload()}>Reload</button></div>
        </div>
      );
    }
    return this.props.children;
  }
}

function Denied() {
  return <div className="card empty"><p className="h sub-title">Not available for your role</p><p className="muted">Ask the owner if you need access to this section.</p></div>;
}
function Redirect({ to }) {
  useEffect(() => { location.replace(to); }, [to]);
  return null;
}
function NotFound() {
  return <div className="card empty"><p className="h sub-title">Page not found</p><a className="btn" href="#/dashboard">Go to dashboard</a></div>;
}

function routeView(parts, can) {
  const [a, b, c] = parts;
  const guard = (perm, el) => (can(perm) ? el : <Denied />);
  switch (a) {
    case undefined:
    case 'dashboard': return <Dashboard />;
    case 'products': return b ? guard('products.view', <ProductDetail id={b} />) : guard('products.view', <ProductsPage />);
    case 'stock': return guard('products.view', <ProductsPage />); // old "Stock" tab
    case 'sales':
      if (b === 'new') return guard('sales.create', <SaleEditor />);
      if (b && c === 'edit') return guard('sales.edit', <SaleEditor editId={b} />);
      return b ? guard('sales.view', <SaleDetail id={b} />) : guard('sales.view', <SalesPage />);
    case 'purchases':
      if (b === 'new') return guard('purchases.create', <PurchaseEditor />);
      return b ? guard('purchases.view', <PurchaseDetail id={b} />) : guard('purchases.view', <PurchasesPage />);
    case 'customers': return b ? guard('customers.view', <CustomerDetail id={b} />) : guard('customers.view', <CustomersPage />);
    case 'suppliers': return b ? guard('suppliers.view', <SupplierDetail id={b} />) : guard('suppliers.view', <SuppliersPage />);
    case 'payments': return guard('payments.view', <PaymentsPage />);
    case 'expenses': return guard('expenses.view', <ExpensesPage />);
    case 'reports': return guard('reports.view', <ReportsPage />);
    case 'data': return <Redirect to="#/settings/data" />; // old address of Backup & Data
    case 'audit': return guard('audit.view', <AuditPage />);
    case 'users': return guard('users.manage', <UsersPage />);
    case 'settings': return b === 'data' ? guard('data.export', <SettingsPage section="data" />) : <SettingsPage />;
    default: return <NotFound />;
  }
}

export default function AppShell() {
  const { user, logout, can } = useSession();
  const { data } = useData();
  const route = useRoute();
  const [menu, setMenu] = useState(false);
  const [printDoc, setPrintDoc] = useState(null);
  const toast = useToast();
  useBackupScheduler(toast);

  useEffect(() => { setMenu(false); }, [route.path]);
  useEffect(() => {
    if (!route.parts.length) location.replace('#/dashboard');
  }, [route.parts.length]);
  // A temporary password must be changed first: keep the address on Settings so the post-change redirect lands on the dashboard.
  useEffect(() => {
    if (user.mustChangePassword && route.path !== '/settings') location.replace('#/settings');
  }, [user.mustChangePassword, route.path]);

  function print(doc) {
    flushSync(() => setPrintDoc(doc));
    try { window.print(); } catch { /* print unavailable */ }
  }

  const current = route.parts.slice(0, 2).join('/');
  const active = (id) => current === id || (id !== 'sales/new' && route.parts[0] === id && current !== 'sales/new');
  const nav = NAV.filter(([, , , perm]) => can(perm));

  return (
    <PrintCtx.Provider value={print}>
      <div className="app">
        <header className="topbar">
          <button type="button" className="icon-btn menu-btn" aria-label="Open menu" aria-expanded={menu} onClick={() => setMenu(true)}><MenuIcon /></button>
          <a className="brand" href="#/dashboard">
            <Logo />
            <div>
              <div className="h brand-name">{data.settings.shopName}</div>
              <div className="brand-sub">{data.settings.tagline || 'Tyre Stock & Sales Manager'}</div>
            </div>
          </a>
          <div className="top-user">
            <span className="who"><strong>{user.name}</strong><span>{ROLES[user.role]}</span></span>
            <button type="button" className="tab tab-logout" onClick={logout}><LogoutIcon /> <span className="hide-sm">Logout</span></button>
          </div>
        </header>
        <div className="shell">
          {menu && <div className="scrim" onClick={() => setMenu(false)} aria-hidden="true" />}
          <nav className={'side' + (menu ? ' side-open' : '')} aria-label="Sections">
            <div className="side-head">
              <span className="h">Menu</span>
              <button type="button" className="icon-btn" aria-label="Close menu" onClick={() => setMenu(false)}><XIcon /></button>
            </div>
            {nav.map(([id, label, Icon]) => (
              <a key={id} href={'#/' + id} className={'nav-link' + (active(id) ? ' nav-on' : '')} aria-current={active(id) ? 'page' : undefined}>
                <Icon />{label}
              </a>
            ))}
            {user.defaultPassword || user.mustChangePassword ? (
              <a href="#/settings" className="nav-warn"><AlertIcon />Change your password</a>
            ) : null}
          </nav>
          <main className="main" id="main">
            <Boundary routeKey={route.path}>{user.mustChangePassword ? <SettingsPage /> : routeView(route.parts, can)}</Boundary>
          </main>
        </div>
      </div>
      <div className="print-area">
        <PrintDoc doc={printDoc} />
      </div>
    </PrintCtx.Provider>
  );
}
