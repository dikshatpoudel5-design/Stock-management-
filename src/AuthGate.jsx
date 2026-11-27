/* Opens the database, then shows the login page until a valid session exists.
 * The application shell is never mounted without a signed-in, active user. */
import { useCallback, useState } from 'react';
import AppShell from './AppShell.jsx';
import LoginPage from './components/LoginPage.jsx';
import { Loading } from './components/ui.jsx';
import { useData } from './state/data.jsx';
import { SessionCtx } from './state/session.js';
import { clearSession, loadSession, login as doLogin, logout as doLogout, sessionUser } from './lib/auth.js';

export default function AuthGate() {
  const { status, data, error, reload } = useData();
  const [session, setSession] = useState(loadSession);

  const login = useCallback(async (u, p) => {
    const res = await doLogin(u, p);
    if (res.ok) { await reload(); setSession(res.session); }
    return res;
  }, [reload]);

  const user = data ? sessionUser(session, data.users) : null;

  const logout = useCallback(async () => {
    await doLogout(user);
    setSession(null);
  }, [user]);

  if (status === 'loading') return <div className="boot"><Loading text="Opening shop records…" /></div>;
  if (status === 'error') {
    return (
      <div className="boot">
        <div className="card pad stack-sm" style={{ maxWidth: 520 }}>
          <h1 className="h sub-title">The local database could not be opened</h1>
          <p className="err-msg">{error?.message || String(error)}</p>
          <p className="muted sm">Nothing has been changed. Use a normal (not private/incognito) window of Chrome, Edge or Firefox, then reload. If this keeps happening, restore from your latest backup file.</p>
          <button type="button" className="btn" onClick={() => location.reload()}>Reload</button>
        </div>
      </div>
    );
  }

  if (!user) {
    if (session) clearSession(); // expired, disabled or revoked
    return <LoginPage onLogin={login} />;
  }
  return (
    <SessionCtx.Provider value={{ user, logout }}>
      <AppShell />
    </SessionCtx.Provider>
  );
}
