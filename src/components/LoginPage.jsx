import { useState } from 'react';
import { EyeIcon, EyeOffIcon, LockIcon, Logo, UserIcon } from './icons.jsx';
import { Msg } from './ui.jsx';

export default function LoginPage({ onLogin }) {
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function submit(e) {
    e.preventDefault();
    if (busy) return;
    if (!userId.trim() || !password) {
      setError('Enter your User ID and password.');
      return;
    }
    setBusy(true);
    setError('');
    // Let the "Signing in…" state paint before the (deliberately slow) hash runs.
    setTimeout(async () => {
      let res;
      try { res = await onLogin(userId, password); } catch (err) { res = { ok: false, error: 'Could not sign in: ' + (err?.message || err) }; }
      if (!res.ok) {
        setError(res.error);
        setPassword('');
        setBusy(false);
      }
    }, 30);
  }

  return (
    <div className="login">
      <aside className="login-side" aria-hidden="true">
        <div className="brand">
          <Logo />
          <div>
            <div className="h brand-name">Kheral Impourium</div>
            <div className="brand-sub">Tyre Stock &amp; Sales Manager</div>
          </div>
        </div>
        <div className="login-pitch">
          <div className="h login-pitch-title">Stock, sales and dues — in one place.</div>
          <p className="login-pitch-text">Track every tyre by size, brand and rack, print bills, and keep customer dues settled.</p>
        </div>
        <div className="login-side-foot">Authorised staff only</div>
      </aside>

      <main className="login-main">
        <form className="card login-card" onSubmit={submit} noValidate aria-labelledby="login-title">
          <div className="brand login-brand-mobile">
            <Logo />
            <div>
              <div className="h brand-name">Kheral Impourium</div>
              <div className="brand-sub">Tyre Stock &amp; Sales Manager</div>
            </div>
          </div>

          <div className="stack-sm">
            <span className="login-lock"><LockIcon /></span>
            <h1 id="login-title" className="h sec-title">Sign in</h1>
            <p className="muted">Enter your credentials to open the stock dashboard.</p>
          </div>

          <div className="field">
            <label className="label" htmlFor="login-user">User ID</label>
            <div className="login-input">
              <UserIcon />
              <input
                id="login-user"
                className="input"
                type="text"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck="false"
                autoFocus
                value={userId}
                onChange={(e) => { setUserId(e.target.value); setError(''); }}
                aria-invalid={!!error}
                aria-describedby={error ? 'login-error' : undefined}
              />
            </div>
          </div>

          <div className="field">
            <label className="label" htmlFor="login-pass">Password</label>
            <div className="login-input">
              <LockIcon />
              <input
                id="login-pass"
                className="input login-pass"
                type={show ? 'text' : 'password'}
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError(''); }}
                aria-invalid={!!error}
                aria-describedby={error ? 'login-error' : undefined}
              />
              <button
                type="button"
                className="login-eye"
                onClick={() => setShow((s) => !s)}
                aria-label={show ? 'Hide password' : 'Show password'}
                aria-pressed={show}
                aria-controls="login-pass"
              >
                {show ? <EyeOffIcon /> : <EyeIcon />}
              </button>
            </div>
          </div>

          <div id="login-error"><Msg cls="err-msg" role="alert" text={error} /></div>

          <button type="submit" className="btn btn-amber btn-wide login-btn" disabled={busy}>
            {busy ? 'Signing in…' : 'Log in'}
          </button>

          <p className="sm muted login-foot">Each staff member uses their own account. Your session ends when you log out or close this tab.</p>
        </form>
      </main>
    </div>
  );
}
