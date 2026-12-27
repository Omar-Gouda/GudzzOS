# GudzzOS

GudzzOS is a personal workspace for tasks, calendar entries, notes, reminders, finances, learning, goals, habits, and projects. It uses a grayscale design system, a floating navigation dock, IndexedDB for local availability, and an optional self-hosted PostgreSQL API for accounts and sync.

## Current architecture

```mermaid
flowchart LR
  A[Desktop, phone, or tablet browser] --> B[React + Vite workspace]
  B <--> C[IndexedDB cache and pending operation queue]
  B -->|same-origin API, session cookie| D[Node.js + Express API]
  D --> E[(PostgreSQL authoritative records)]
  D --> F[(PostgreSQL session table)]
  G[Cloudflare Tunnel HTTPS] --> D
```

The app preserves the existing IndexedDB workspace. When you sign in to the self-hosted API, local records are merged additively by record ID. Each changed record is version checked; concurrent conflicts use the server copy. IndexedDB remains available offline and queues CRUD operations until reconnect. PostgreSQL is authoritative for a signed-in, connected workspace. This sync implementation has not yet been exercised against a running PostgreSQL instance on this machine.

Frontend responsibilities now live in dedicated Dashboard, Collection, CalendarView, FinanceAnalytics, FinanceWallet, SearchOverlay, NotificationsSettings, and shared UI modules. Finance math remains in `frontend/src/lib/finance.js`; local date, recurrence, and source-to-calendar projection rules are in `frontend/src/lib/`. API record validation and notification dispatch are separate from Express routes.

## Run locally

Requirements: Node.js 20.19+ or 22.12+, npm, and Docker Desktop with its Linux engine running.

Open two PowerShell windows.

**1. Start PostgreSQL and the API:**

```powershell
cd D:\GudzzOS\backend
Copy-Item .env.example .env
# Edit .env and replace both example password/secret values before starting.
docker compose up -d postgres
npm install
npm run migrate
npm run dev
```

**2. Start the frontend:**

```powershell
cd D:\GudzzOS\frontend
npm install
npm run dev
```

Open `http://localhost:5173`, go to Settings, create the first account, then sign in. Registration is locked automatically after that first account. The Vite development proxy sends `/api` requests to `127.0.0.1:3001`.

To run only the frontend without a server, skip the backend commands. Records remain local and the workspace labels them as local changes.

## Environment variables

Copy `backend/.env.example` to `backend/.env` and set:

| Variable | Purpose |
|---|---|
| `NODE_ENV` | `development` locally; `production` enables static frontend serving and secure cookies. |
| `PORT` | API port; defaults to `3001`. |
| `DATABASE_URL` | PostgreSQL connection string. Keep it server-side. |
| `SESSION_SECRET` | Random secret, at least 32 characters. |
| `FRONTEND_ORIGIN` | Exact allowed browser origins, comma separated when needed. |
| `ALLOW_REGISTRATION` | Set `true` for initial account creation; registration also closes after the first account exists. |
| `TRUST_PROXY` | Set `true` only when the API is behind the configured Cloudflare HTTPS proxy. |
| `POSTGRES_PASSWORD` | Docker Compose database password; use the same value in `DATABASE_URL`. |
| `VAPID_PUBLIC_KEY` | Public Web Push application key; safe to return to signed-in clients. |
| `VAPID_PRIVATE_KEY` | Private Web Push key; server only, never put it in frontend variables. |
| `VAPID_SUBJECT` | Contact URI included in the VAPID application identity. |

Generate values locally with:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

The password value generated this way is safe to place unescaped in the sample PostgreSQL URL. Never commit `.env`.

## Card reference security

Finance's Card Wallet is metadata-only. The only card-related fields are network, nickname, cardholder, last four digits, expiry, and an optional billing label. The browser and API expose no full PAN, CVV, passcode, recovery key, or decrypted card secret. The API applies a strict field allowlist to wallet sync records and rejects unknown detail keys. This avoids claiming that an unimplemented encrypted vault is secure; users who need to store complete card credentials should use a dedicated payment-card vault.

## Database and migrations

PostgreSQL is self-hosted by Docker Compose. Its data is in the named Docker volume `gudzzos_pgdata`, mounted inside the container at `/var/lib/postgresql/data`. The exact host path depends on the Docker Desktop data disk; inspect it with:

```powershell
docker volume inspect gudzzos_pgdata
```

The schema is in `backend/migrations/001_initial.sql`. It defines:

- `users`: email and bcrypt password hash.
- `workspace_records`: user-scoped records with typed columns for kind, title, description, category, amount, date, recurrence, status, progress, priority, completion, timestamps, and soft-delete tombstones. A small `details` JSONB field holds less common fields such as event time.
- `applied_sync_operations`: per-user idempotency keys for sync requests.
- `user_sessions`: created by the PostgreSQL session store.

Apply schema changes with `npm run migrate` from `backend/`. The initial migration uses `IF NOT EXISTS`; it does not drop or reset existing database data.

## Web Push setup

The API schedules selected task, reminder, and event notifications in PostgreSQL and polls due jobs while the laptop server runs. Generate an application VAPID pair with `npx web-push generate-vapid-keys` from `backend/`, then put the public key, private key, and a contact address in the server's `.env` as `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT`. The private key stays on the server. Apply all pending migrations with `npm run migrate`. Sign in, open Settings, and use **Enable on this device**; that explicit click is where browser permission is requested. Each device gets its own persisted delivery and retry state. Dated tasks, events, and reminders default to a notification at the record's local time (or 9:00 for date-only records); this can be cleared or changed in the editor. Use **Send test notification** to request an immediate push to each subscribed device. A successful API response means the push service accepted a request; check the device notification tray to confirm receipt.

Web Push depends on browser support, HTTPS (localhost is accepted for development), permission, a reachable push service, and the laptop API being awake at delivery time. A stopped server delays delivery. Recurring records currently do not create a series of future notification jobs. Delivery retries are bounded and expired browser subscriptions are removed.

The notification failures found during this pass had two concrete causes: the API imported `web-push` as a default export even though the installed ESM package exposes named exports, preventing startup; and subscription validation rejected the browser's standard `expirationTime: null` field. The server now imports the named functions and accepts the exact `PushSubscription.toJSON()` shape while still requiring HTTPS endpoints and rejecting unrelated fields.

## Network access

**On trusted local Wi-Fi:** start the frontend with `npm run dev -- --host 0.0.0.0` and open `http://<laptop-LAN-IP>:5173` from another device on the same trusted network. Keep Windows Firewall restricted to your private network. The API and PostgreSQL ports are not published to the LAN; browser API calls go through the Vite proxy.

**Remote access without a VPN app on client devices:** use Cloudflare Tunnel with Cloudflare Access. This requires a Cloudflare account and a domain whose DNS is managed by Cloudflare. First build the frontend, set `NODE_ENV=production` and `TRUST_PROXY=true`, then start the API from `backend/`; it serves `frontend/dist` and the API on port 3001. Install `cloudflared` on the laptop, create a named tunnel in the Cloudflare dashboard, and configure a public hostname to route to `http://127.0.0.1:3001`. Keep the tunnel credentials only on the laptop. Do not publish PostgreSQL or port 5432.

Create a Cloudflare Access self-hosted application for that hostname before sharing it. Add an allow policy for your identity and require an MFA method. Keep GudzzOS's own login enabled too; the tunnel must not bypass API authentication. In Cloudflare, configure the application session lifetime and identity provider to match your account security needs. Browser clients use ordinary HTTPS and do not need a VPN client. Follow [Cloudflare Tunnel fundamentals](https://developers.cloudflare.com/tunnel/concepts/), [Access self-hosted applications](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/choose-application/), and [MFA requirements](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/mfa-requirements/).

Remote access depends on Cloudflare's account, DNS, and tunnel services, plus the laptop staying powered on and connected to the internet. If the tunnel is unavailable, GudzzOS remains usable on the laptop and trusted local network; remote clients with a local cache can still work offline. A Cloudflare Access login adds an outer access check and does not replace the app's session authentication.

Build and start production locally:

```powershell
cd D:\GudzzOS
npm --prefix frontend run build
cd backend
npm start
```

Do not expose port 5432 publicly. A direct LAN HTTP session is not encrypted; use a trusted private network for local development and the Cloudflare HTTPS hostname for remote use.

## Back up and restore

Create a PostgreSQL custom-format backup without streaming binary data through PowerShell:

```powershell
cd D:\GudzzOS\backend
docker compose exec -T postgres pg_dump -U gudzzos -d gudzzos -Fc -f /tmp/gudzzos.dump
docker cp gudzzos-postgres:/tmp/gudzzos.dump .\gudzzos-backup.dump
```

For a scheduled daily backup, Task Scheduler can run this repository script:

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File D:\GudzzOS\backend\backup.ps1
```

Set the task to run only when the laptop is awake and Docker is running. It writes timestamped files under `backend/backups/`; those files are ignored by Git. Copy backups to a separate encrypted disk periodically for protection from laptop or disk failure.

Restore into a new database, preserving the current one:

```powershell
docker cp .\gudzzos-backup.dump gudzzos-postgres:/tmp/gudzzos-backup.dump
docker compose exec -T postgres createdb -U gudzzos gudzzos_restore
docker compose exec -T postgres pg_restore -U gudzzos -d gudzzos_restore --no-owner /tmp/gudzzos-backup.dump
```

For browser-local data, use Settings → Export backup and Restore backup. JSON restore replaces that browser’s current local workspace, so export its current state first if you need to keep it.

## Verification

From `frontend/`:

```powershell
npm run lint
npm test
npm run build
```

From `backend/`:

```powershell
npm run lint
```

Frontend checks: `npm run lint`, `npm test`, and `npm run build` pass. Nine frontend unit tests cover finance calculations, Monday-first grid alignment, local date keys, recurrence, and unified calendar source projections. Backend checks: `npm run lint` and `npm test` pass; nine unit tests cover browser subscription payload validation, per-device retries, expired endpoints, and wallet allowlisting. Live PostgreSQL integration checks passed for health, registration/session auth, VAPID config, preferences, browser-shaped subscription persistence, duplicate upsert, two device subscriptions, HTTPS validation, unsubscribe, safe wallet sync, CVV rejection, scheduled notification persistence, and a transient delivery retry followed by success using an injected transport. Actual browser push delivery, multi-device sync, offline reconnection, and conflict behavior remain untested.

## Current machine status and remaining limits

- PostgreSQL 17 is running locally in Docker on `127.0.0.1:5432`; migrations 001–004 are applied. `backend/.env` contains newly generated local-only database, session, and VAPID secrets and is ignored by Git. The API is running on `127.0.0.1:3001`.
- Auth, session cookies, preference endpoints, wallet allowlisting, and job scheduling were exercised against that database. No test account or test records were retained.
- IndexedDB remains available as the local cache and pending operation queue. Signed-in online workspaces use PostgreSQL as the server authority.
- If the laptop server is off, already-open devices retain their local cached data and can queue changes. Devices without a local cache cannot fetch the workspace until the server returns. Pending changes are sent on reconnect.
- Recurrence is stored on dated financial records but does not generate future months. Add each month’s expected/received income and debt entry to keep historical reports accurate when amounts change.
- Calendar month, week, and day views project events, tasks, reminders, projects, goals, courses, and dated finance records from their original collections. Edit, drag reschedule, completion, and confirmed deletion target the original record. Web Push has a per-device queue and bounded retry logic; device receipt and click behavior still need a real browser subscription.
- The production build completed without a chunk-size warning. Browser UI automation was unavailable because the computer-use browser host did not start.
