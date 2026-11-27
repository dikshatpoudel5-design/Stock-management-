import { useEffect, useRef, useState } from 'react';
import { Empty, Field, Modal, PageHead, SearchBox, useAction, useShowMore } from '../components/ui.jsx';
import { PlusIcon } from '../components/icons.jsx';
import { useData } from '../state/data.jsx';
import { useSession } from '../state/session.js';
import { changeOwnPassword, createUser, resetPassword, updateSettings, updateUser } from '../db/services.js';
import { ROLES } from '../lib/permissions.js';
import { passwordProblem } from '../lib/defaults.js';
import { useToast } from '../state/toast.jsx';
import { navigate } from '../state/router.js';
import DataPage from './DataBackup.jsx';
import { fmtDateTime, matches, tokensOf } from '../lib/utils.js';

const ROLE_HELP = {
  owner: 'Everything, including users, settings, restore and voiding expenses.',
  manager: 'Sales, inventory, purchases, payments, expenses, reports and backups.',
  sales: 'New sales, invoices, returns, customer records and receiving payments. Cannot see purchase costs or profit.',
  inventory: 'Products, stock adjustments, purchases (on credit) and suppliers. Cannot see sales money or profit.'
};

function UserForm({ target, onClose }) {
  const { user } = useSession();
  const [act, busy] = useAction();
  const [f, setF] = useState(() => target ? { name: target.name, role: target.role, active: target.active } : { username: '', name: '', role: 'sales', password: '', active: true });
  const [pw, setPw] = useState('');
  const bind = (k) => ({ value: f[k], onChange: (e) => setF((x) => ({ ...x, [k]: e.target.value })) });
  async function save(e) {
    e.preventDefault();
    const r = target ? await act(updateUser, [user, target.id, f], 'User updated.') : await act(createUser, [user, f], 'User ' + f.username + ' created. They will be asked to change the password.');
    if (r) onClose();
  }
  async function reset() {
    const r = await act(resetPassword, [user, target.id, pw], 'Password reset. Their other sessions are signed out.');
    if (r) setPw('');
  }
  return (
    <Modal title={target ? 'Edit ' + target.username : 'Add user'} onClose={onClose}
      footer={<><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="submit" form="user-form" className="btn btn-amber" disabled={busy}>Save</button></>}>
      <form id="user-form" className="stack-sm" onSubmit={save} noValidate>
        {!target && <Field label="User ID (for sign-in)" req id="u-id" hint="3–32 letters, numbers, . _ -"><input id="u-id" className="input" autoCapitalize="none" {...bind('username')} /></Field>}
        <Field label="Full name" req id="u-name"><input id="u-name" className="input" {...bind('name')} /></Field>
        <Field label="Role" id="u-role" hint={ROLE_HELP[f.role]}>
          <select id="u-role" className="input" {...bind('role')}>{Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </Field>
        {!target && <Field label="Temporary password" req id="u-pw" hint="At least 8 characters with a letter and a number. They must change it at first sign-in."><input id="u-pw" className="input" type="password" autoComplete="new-password" {...bind('password')} /></Field>}
        {target && <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF((x) => ({ ...x, active: e.target.checked }))} /> Account active (untick to block sign-in)</label>}
      </form>
      {target && (
        <div className="stack-sm" style={{ marginTop: 16 }}>
          <Field label="Reset password" id="u-reset"><input id="u-reset" className="input" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="New temporary password" /></Field>
          <div><button type="button" className="btn btn-ghost" disabled={busy || !pw} onClick={reset}>Reset password</button></div>
        </div>
      )}
    </Modal>
  );
}

export function UsersPage() {
  const { data } = useData();
  const [editing, setEditing] = useState(null);
  return (
    <section className="stack">
      <PageHead title="Users & Roles" sub="Each staff member signs in with their own account, so every action is recorded under their name.">
        <button type="button" className="btn btn-amber" onClick={() => setEditing({})}><PlusIcon />Add user</button>
      </PageHead>
      <div className="tbl-wrap">
        <table className="rtable">
          <thead><tr><th>User ID</th><th>Name</th><th>Role</th><th>Status</th><th>Last sign-in</th><th><span className="sr">Actions</span></th></tr></thead>
          <tbody>
            {data.users.map((u) => (
              <tr key={u.id} className={u.active ? '' : 'row-muted'}>
                <td data-label="User ID" className="mono">{u.username}</td>
                <td data-label="Name">{u.name}</td>
                <td data-label="Role">{ROLES[u.role]}</td>
                <td data-label="Status">{u.active ? <span className="badge badge-ok">Active</span> : <span className="badge badge-muted">Disabled</span>}{u.mustChangePassword && <span className="badge badge-warn">Temp password</span>}</td>
                <td data-label="Last sign-in" className="sm">{u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : '—'}</td>
                <td className="actions"><button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(u)}>Edit</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card pad stack-xs">
        <h2 className="h sub-title">What each role can do</h2>
        {Object.entries(ROLES).map(([k, v]) => <p key={k}><strong>{v}:</strong> {ROLE_HELP[k]}</p>)}
      </div>
      {editing && <UserForm target={editing.id ? editing : null} onClose={() => setEditing(null)} />}
    </section>
  );
}

export function AuditPage() {
  const { data } = useData();
  const [q, setQ] = useState('');
  const [who, setWho] = useState('');
  const toks = tokensOf(q);
  const rows = data.auditLog.filter((a) => (!who || a.userId === who) && matches(a.summary + ' ' + a.action + ' ' + a.userName, toks));
  const [shown, more] = useShowMore(rows, 100);
  return (
    <section className="stack">
      <PageHead title="Activity Log" sub="Every important change, who made it and when. Entries cannot be edited from the app." />
      <div className="card pad stack-sm">
        <SearchBox id="audit-search" value={q} onChange={setQ} placeholder="Search e.g. KI-0012, void, Ram" label="Search activity" />
        <select className="input input-date" aria-label="User" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">All users</option>
          {data.users.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.username})</option>)}
        </select>
      </div>
      {rows.length === 0 ? <Empty>No activity matches.</Empty> : (
        <div className="tbl-wrap">
          <table className="rtable">
            <thead><tr><th>When</th><th>User</th><th>Action</th><th>Details</th></tr></thead>
            <tbody>{shown.map((a) => <tr key={a.id}><td data-label="When" className="sm">{fmtDateTime(a.at)}</td><td data-label="User">{a.userName}</td><td data-label="Action" className="mono sm">{a.action}</td><td data-label="Details">{a.summary}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      {more}
    </section>
  );
}

export function SettingsPage({ section = 'general' }) {
  const { data, run } = useData();
  const { user, can } = useSession();
  const toast = useToast();
  const [act, busy] = useAction();
  const [s, setS] = useState(() => ({ ...data.settings }));
  const [pw, setPw] = useState({ current: '', next: '', again: '' });
  const [pwErr, setPwErr] = useState('');
  const [pwState, setPwState] = useState('idle'); // idle | saving | done
  const redirectTimer = useRef(null);
  useEffect(() => () => clearTimeout(redirectTimer.current), []);
  const bind = (k) => ({ value: s[k] ?? '', onChange: (e) => setS((x) => ({ ...x, [k]: e.target.value })) });
  const editable = can('settings.edit');

  async function changePw(e) {
    e.preventDefault();
    setPwErr('');
    if (!pw.current) return setPwErr('Enter your current password.');
    const problem = passwordProblem(pw.next, user.username);
    if (problem) return setPwErr(problem);
    if (pw.next !== pw.again) return setPwErr('The new password and its confirmation do not match.');
    if (pwState !== 'idle') return;
    setPwState('saving');
    try {
      // Resolves only after the new password hash is durably committed and screens are reloaded.
      await run(changeOwnPassword, user, pw.current, pw.next, pw.again);
    } catch (err) {
      setPwState('idle');
      setPwErr((err?.message || 'Password was not changed.') + ' Please try again.');
      return;
    }
    setPw({ current: '', next: '', again: '' });
    setPwState('done');
    toast.ok('Password changed successfully!');
    // Same session continues (no sign-out); go to the dashboard after a short pause.
    redirectTimer.current = setTimeout(() => navigate('/dashboard'), 1500);
  }

  const showData = can('data.export') && !user.mustChangePassword;
  const tab = section === 'data' && showData ? 'data' : 'general';
  return (
    <section className="stack">
      <PageHead title="Settings" />
      {showData && (
        <nav className="subtabs" aria-label="Settings sections">
          <a href="#/settings" className={'chip' + (tab === 'general' ? ' chip-on' : '')} aria-current={tab === 'general' ? 'page' : undefined}>General</a>
          <a href="#/settings/data" className={'chip' + (tab === 'data' ? ' chip-on' : '')} aria-current={tab === 'data' ? 'page' : undefined}>Data Management</a>
        </nav>
      )}
      {tab === 'data' ? <DataPage /> : (
      <div className="stack" style={{ maxWidth: 860 }}>
      <form className="card pad stack-sm" onSubmit={changePw} noValidate>
        <h2 className="h sub-title">My password</h2>
        {(user.defaultPassword || user.mustChangePassword) && <p className="warn-msg">Please change {user.defaultPassword ? 'the original shared password' : 'your temporary password'} now.</p>}
        <p className="muted sm">Signed in as <strong>{user.username}</strong> ({ROLES[user.role]}).</p>
        <div className="form-grid3">
          <Field label="Current password" id="pw-c"><input id="pw-c" className="input" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw((x) => ({ ...x, current: e.target.value }))} /></Field>
          <Field label="New password" id="pw-n" hint="At least 8 characters, with a letter and a number"><input id="pw-n" className="input" type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw((x) => ({ ...x, next: e.target.value }))} /></Field>
          <Field label="New password again" id="pw-a"><input id="pw-a" className="input" type="password" autoComplete="new-password" value={pw.again} onChange={(e) => setPw((x) => ({ ...x, again: e.target.value }))} /></Field>
        </div>
        {pwErr && <p className="err-msg" role="alert">{pwErr}</p>}
        {pwState === 'done' && <p className="ok-msg" role="status">Password changed successfully! Taking you to the dashboard…</p>}
        <div><button type="submit" className="btn" disabled={pwState !== 'idle' || !pw.current || !pw.next}>{pwState === 'saving' ? 'Saving…' : pwState === 'done' ? 'Saved' : 'Change password'}</button></div>
      </form>

      <form className="card pad stack-sm" onSubmit={(e) => { e.preventDefault(); act(updateSettings, [user, s], 'Settings saved.'); }} noValidate>
        <h2 className="h sub-title">Shop details (printed on invoices)</h2>
        {!editable && <p className="muted sm">Only the owner can change these.</p>}
        <fieldset disabled={!editable} className="plain-fieldset">
          <div className="form-grid">
            <Field label="Shop name" req id="st-name"><input id="st-name" className="input" {...bind('shopName')} /></Field>
            <Field label="Tagline" id="st-tag"><input id="st-tag" className="input" {...bind('tagline')} /></Field>
            <Field label="Address" id="st-addr"><input id="st-addr" className="input" {...bind('address')} /></Field>
            <Field label="Phone" id="st-phone"><input id="st-phone" className="input" {...bind('phone')} /></Field>
            <Field label="Shop PAN / VAT no." id="st-pan" hint="9 digits; printed on invoices if set"><input id="st-pan" className="input" inputMode="numeric" maxLength={9} {...bind('pan')} /></Field>
            <Field label="Receipt printer width" id="st-w"><select id="st-w" className="input" {...bind('receiptWidth')}><option value="80">80 mm</option><option value="58">58 mm</option></select></Field>
            <Field label="Default minimum stock for new products" id="st-min"><input id="st-min" className="input" type="number" min="0" step="1" {...bind('defaultMinStock')} /></Field>
            <Field label="Warn when browser storage is this full (%)" id="st-store" hint="50–99. Default 90."><input id="st-store" className="input" type="number" min="50" max="99" step="1" {...bind('storageWarnPct')} /></Field>
            <Field label="Invoice footer" id="st-foot"><input id="st-foot" className="input" {...bind('invoiceFooter')} /></Field>
          </div>
          <p className="note">Invoices printed by this app are ordinary sales invoices. They have not been verified against Nepal IRD tax-invoice / VAT-bill requirements (e.g. IRD-approved billing software, buyer PAN, VAT breakdown). Use your IRD-registered bill book or approved software where a tax invoice is legally required.</p>
          <div><button type="submit" className="btn btn-amber" disabled={busy}>Save settings</button></div>
        </fieldset>
      </form>
      </div>
      )}
    </section>
  );
}
