/* Role-based permissions. Checked in the UI (to hide actions) AND in every
 * data service (so a hidden button is not the only barrier). Both run in the
 * browser, so they stop mistakes and casual misuse — not a determined user
 * with DevTools. See docs/PRODUCTION-ARCHITECTURE.md. */

export const ROLES = {
  owner: 'Owner / Admin',
  manager: 'Manager',
  sales: 'Sales Staff',
  inventory: 'Inventory Staff'
};

const ALL = ['owner', 'manager', 'sales', 'inventory'];
const OM = ['owner', 'manager'];

const MATRIX = {
  'dashboard.view': ALL,
  'dashboard.finance': OM,
  'products.view': ALL,
  'products.edit': ['owner', 'manager', 'inventory'],
  'products.viewCost': ['owner', 'manager', 'inventory'],
  'stock.adjust': ['owner', 'manager', 'inventory'],
  'sales.view': ['owner', 'manager', 'sales'],
  'sales.create': ['owner', 'manager', 'sales'],
  'sales.edit': OM,
  'sales.cancel': OM,
  'sales.return': ['owner', 'manager', 'sales'],
  'payments.view': ['owner', 'manager', 'sales'],
  'payments.receive': ['owner', 'manager', 'sales'],
  'payments.refund': OM,
  'payments.void': OM,
  'purchases.view': ['owner', 'manager', 'inventory'],
  'purchases.create': ['owner', 'manager', 'inventory'],
  'purchases.pay': OM,
  'purchases.cancel': OM,
  'purchases.return': ['owner', 'manager', 'inventory'],
  'customers.view': ['owner', 'manager', 'sales'],
  'customers.edit': ['owner', 'manager', 'sales'],
  'suppliers.view': ['owner', 'manager', 'inventory'],
  'suppliers.edit': ['owner', 'manager', 'inventory'],
  'expenses.view': OM,
  'expenses.create': OM,
  'expenses.void': ['owner'],
  'reports.view': OM,
  'data.export': OM,
  'data.restore': ['owner'],
  'audit.view': OM,
  'users.manage': ['owner'],
  'settings.edit': ['owner']
};

export function can(user, perm) {
  if (!user || !user.active) return false;
  const roles = MATRIX[perm];
  if (!roles) throw new Error('Unknown permission: ' + perm);
  return roles.includes(user.role);
}

export class AppError extends Error {
  constructor(message, code) { super(message); this.name = 'AppError'; this.code = code || 'invalid'; }
}

export function requirePerm(user, perm) {
  if (!can(user, perm)) throw new AppError('Your role (' + (ROLES[user?.role] || 'unknown') + ') is not allowed to do this.', 'forbidden');
}
