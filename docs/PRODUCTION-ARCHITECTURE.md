# Kheral Impourium — data, security and the path to production

## How it works today (local-only)

| Part | Where | Notes |
|---|---|---|
| Business records | Browser **IndexedDB** database `kheral_impourium` on one computer | Products, stock movements, customers, suppliers, sales, purchases, payments, returns, expenses, audit log, users |
| Writes | `src/db/services.js` | Each operation runs in **one IndexedDB transaction** (all-or-nothing), checks the user's role, validates input, records stock movements and an audit entry |
| Calculations | `src/lib/ledger.js` (pure functions, unit-tested) | Balances, payment status, reports. Nothing on screen is a typed-in total |
| Sign-in | `src/lib/auth.js` | Per-user salted, iterated SHA-256 hashes stored in IndexedDB. Session marker in `sessionStorage` (per tab, 12 h) |
| Undo | In-browser snapshots (daily + before restore/import, 14 kept) | Lost if browser data is cleared |
| Backups | `src/db/backup.js`: versioned JSON files (SHA-256 checksum) written to a chosen folder on a daily/weekly schedule **while the app is open** (Chrome/Edge File System Access API), or downloaded on demand. History kept per device | The only protection against a wiped browser or a dead disk. Nothing runs while the browser is closed — a server/cloud backup is the future option |

**Not synced.** Two computers each have their own separate database. Opening the app on another PC does not show this PC's records.

## Security limits of the local version (read before using for real money)

1. **The browser is the trust boundary.** Anyone who can use this Windows account can open DevTools and read or change IndexedDB directly, bypassing roles, validation and the audit log. Roles stop mistakes and casual misuse, not a determined insider.
2. **Password hashes are in the browser and in backup files.** They are salted and slowed down (20,000 SHA-256 rounds), but a stolen backup file can be brute-forced offline if passwords are weak. Use long passwords and keep backup files private.
3. **No encryption at rest.** Data is protected only by the Windows account and disk. Use a Windows password and BitLocker on the shop PC.
4. **The audit log is tamper-evident only to app users**, not to someone editing the database directly.
5. **Invoices are not IRD-certified tax invoices.** Nepal IRD rules for VAT bills / approved billing software have not been verified or implemented.

## Recommended production architecture

```
 Shop PCs / phones (this React app, offline-capable)
        │  HTTPS (TLS) + short-lived access token (httpOnly cookie)
        ▼
 API server  (Node.js / Fastify or similar)
   • Authentication: Argon2id password hashes, login rate-limit, optional 2FA for Owner
   • Authorisation: the same permission matrix as src/lib/permissions.js, enforced HERE
   • Business rules: port of src/db/services.js — each call is one SQL transaction
   • Append-only audit log written by the server (user id from the token, never from the client)
        ▼
 PostgreSQL (managed, daily encrypted backups + point-in-time recovery)
```

### Why the current code ports cleanly

- **Every record has a random UUID `id`**, `createdAt`/`updatedAt`, and `createdBy`, so records created offline on two devices never collide.
- **Stock is a ledger** (`stockMovements`), and money is a ledger (`payments` with direction, voids instead of deletes). Ledgers merge safely; overwritten totals do not.
- **All writes already go through one service layer.** Replace `runTx(...)` with `fetch('/api/...')` and move the function body to the server.
- **Duplicate protection uses submission ids (`submitId`)** — these become idempotency keys on the API, so a retried request after a network drop is not saved twice.

### Sync options

1. **Online-first (simplest, recommended):** the server is the single source of truth; the browser keeps a read cache. Requires internet at the counter.
2. **Offline-first:** keep IndexedDB as an outbox. Queue each service call with its `submitId`, replay to the server when online, and let the server reject conflicts (e.g. stock went negative because another counter sold the last tyre). Invoice numbers must then be issued by the server, or prefixed per device (e.g. `KI-A-0001`).

### Before going live with the server version

- Move invoice numbering, stock checks and payment validation to the server.
- Add HTTPS, CSRF protection, Content-Security-Policy and security headers.
- Separate the Owner account from day-to-day sales accounts; enable 2FA for Owner.
- Restore-test the backups every month.
- Have a Nepal accountant confirm the invoice format, fiscal-year (Shrawan–Ashadh) reports and VAT treatment.
