/* Local, multi-user sign-in.
 *
 * SECURITY NOTE: users and password hashes live in this browser's IndexedDB.
 * Passwords are never stored — only a per-user salted, iterated SHA-256 hash.
 * This keeps staff accounts separate and records who did what, but it is NOT
 * server-grade security: anyone with access to this computer's browser
 * profile and DevTools can read or alter local data. See
 * docs/PRODUCTION-ARCHITECTURE.md for the server-backed design. */
import { runTx } from '../db/idb.js';
import { hashPassword, randomSalt, safeEqual, toHexBytes } from './hash.js';
import { nowIso, uid } from './utils.js';
import { isDefaultCredential } from './defaults.js';

const SESSION_KEY = 'kheral_session_v2';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const LOCK_KEY = 'kheral_login_lock_v1';
const MAX_ATTEMPTS = 5;
const LOCK_MS = 30 * 1000;

/* sessionStorage: survives refresh, cleared when the tab closes. Never holds the password. */
function read(key) { try { return JSON.parse(sessionStorage.getItem(key) || 'null'); } catch { return null; } }
function write(key, value) { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ } }
function remove(key) { try { sessionStorage.removeItem(key); } catch { /* storage blocked */ } }

export function loadSession() {
  const s = read(SESSION_KEY);
  if (s && typeof s.exp === 'number' && s.exp > Date.now() && s.userId) return s;
  if (s) remove(SESSION_KEY);
  return null;
}
export function clearSession() { remove(SESSION_KEY); }

/* A session is valid only while its user exists, is active, and their sessions were not revoked. */
export function sessionUser(session, users) {
  if (!session) return null;
  const u = users.find((x) => x.id === session.userId);
  if (!u || !u.active || (u.sessionVersion || 0) !== (session.sv || 0)) return null;
  return u;
}

export function lockRemaining() {
  const l = read(LOCK_KEY);
  return l?.until ? Math.max(0, l.until - Date.now()) : 0;
}

function auditEntry(user, action, summary) {
  return { id: uid(), at: nowIso(), userId: user?.id || null, userName: user?.name || 'unknown', action, entity: 'user', entityId: user?.id || null, summary };
}

/* Returns { ok, session } or { ok:false, error }. */
export async function login(usernameIn, password) {
  const wait = lockRemaining();
  if (wait > 0) return { ok: false, error: 'Too many failed attempts. Try again in ' + Math.ceil(wait / 1000) + ' seconds.' };
  const username = String(usernameIn || '').trim().toLowerCase();

  const user = username ? (await runTx(['users'], 'readonly', (t) => t.byIndex('users', 'username', username)))[0] : null;
  // Hash even for unknown users so response time does not reveal which User IDs exist.
  const candidate = hashPassword(user?.salt || 'kheral::dummy', username, password);
  const good = !!user && user.active && safeEqual(candidate, user.hash);

  if (!good) {
    const fails = (read(LOCK_KEY)?.fails || 0) + 1;
    try {
      await runTx(['auditLog'], 'readwrite', (t) => t.put('auditLog', auditEntry(null, 'login.failed', 'Failed sign-in for User ID “' + username.slice(0, 40) + '”' + (user && !user.active ? ' (account disabled)' : ''))));
    } catch { /* logging failure must not block sign-in */ }
    if (fails >= MAX_ATTEMPTS) {
      write(LOCK_KEY, { fails: 0, until: Date.now() + LOCK_MS });
      return { ok: false, error: 'Too many failed attempts. Try again in ' + LOCK_MS / 1000 + ' seconds.' };
    }
    write(LOCK_KEY, { fails });
    const left = MAX_ATTEMPTS - fails;
    return { ok: false, error: (user && !user.active ? 'This account is disabled. Ask the owner.' : 'Incorrect User ID or password.') + ' ' + left + ' attempt' + (left === 1 ? '' : 's') + ' left.' };
  }

  remove(LOCK_KEY);
  // Upgrade the original shared-salt owner hash to a per-user random salt on first sign-in.
  const isDefault = isDefaultCredential(username, password);
  const upgrade = user.bootstrap ? { salt: randomSalt() } : null;
  if (upgrade) upgrade.hash = hashPassword(upgrade.salt, username, password);
  await runTx(['users', 'auditLog'], 'readwrite', async (t) => {
    const u = await t.get('users', user.id);
    if (upgrade) { u.salt = upgrade.salt; u.hash = upgrade.hash; delete u.bootstrap; }
    // Re-derived from the password actually typed, so the warning is shown exactly when the shared password is in use.
    u.defaultPassword = isDefault;
    u.lastLoginAt = nowIso();
    await t.put('users', u);
    await t.put('auditLog', auditEntry(u, 'login', u.username + ' signed in'));
  });
  const token = toHexBytes(globalThis.crypto?.getRandomValues ? crypto.getRandomValues(new Uint8Array(16)) : new TextEncoder().encode(uid()));
  const session = { userId: user.id, sv: user.sessionVersion || 0, token, exp: Date.now() + SESSION_TTL_MS };
  write(SESSION_KEY, session);
  return { ok: true, session };
}

export async function logout(user) {
  remove(SESSION_KEY);
  if (!user) return;
  try { await runTx(['auditLog'], 'readwrite', (t) => t.put('auditLog', auditEntry(user, 'logout', user.username + ' signed out'))); } catch { /* ignore */ }
}
