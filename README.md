# GudzzOS

GudzzOS is a personal workspace for tasks, calendar entries, notes, reminders, finances, learning, goals, habits, and projects. It uses a grayscale glassmorphism design system, a floating navigation dock, IndexedDB for local availability, and an optional self-hosted PostgreSQL API for accounts and sync.

Daily planning includes natural-language quick capture (for example, `Call Ahmed tomorrow at 6pm #work 30m`), recurring tasks that advance when completed, subtasks/checklists, tags and smart lists (Today, Top 3, Overdue, Open, Completed, Archived, Trash), Top 3 priorities, overdue rollover, time estimates and time blocks, archive/trash with undo, command search (`Ctrl/Cmd+K`), and keyboard shortcuts (`N` or `Alt+N` for a task, `Alt+E` for an event, `Alt+H/T/C/F` to navigate). Finance records stay in Finance and do not appear on the calendar.

Habits support specific-day or times-per-week schedules, check-ins, streaks, seven-day history and 30-day completion rates. Goals use milestones, target dates, progress history and linked tasks/projects; projects use status, deadlines, linked tasks/notes and subtask-derived progress; learning courses use lessons/modules and study-session minutes. Notes support pinning, folders, tags, Markdown formatting helpers, `[[Note title]]` links, explicit linked notes and backlinks. Home shows today's habits with check-ins, active goals and active projects.

Finance includes monthly category budgets with remaining/overspend warnings, recurring income/debts/expenses expanded into summaries and forecasts, subscription tracking with monthly/yearly cost, savings goals, debt-payoff progress, a three-month cash-flow forecast, CSV import/export, and receipt attachments on income/debt/expense records. Finance records still never appear on the calendar.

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

The app preserves the existing IndexedDB workspace. When you sign in to the self-hosted API, local records are merged additively by record ID. Each changed record is version checked; concurrent conflicts use the server copy. IndexedDB remains available offline and queues CRUD operations until reconnect. PostgreSQL is authoritative for a signed-in, connected workspace. Sync was exercised end to end on 2026-12-27 against PostgreSQL with two separate browser profiles acting as two devices: a task created locally on device A merged on first sign-in, appeared on device B, and a note created on B appeared back on A after reload.

Frontend structure: `App.jsx` only composes pages and owns routing/modal state. Workspace state, IndexedDB persistence, the pending-operation queue, server sync, and auth live in `frontend/src/hooks/useWorkspace.js` with storage primitives in `frontend/src/lib/db.js`. Page/section definitions are in `frontend/src/lib/sections.js`, Settings is `frontend/src/pages/SettingsPage.jsx`, layout pieces are in `frontend/src/components/layout/`, and feature components (Dashboard, Collection, CalendarView, FinanceAnalytics, FinanceWallet, SearchOverlay, NotificationsSettings) live in `frontend/src/components/`. Finance math remains in `frontend/src/lib/finance.js`; local date, recurrence, and source-to-calendar projection rules are in `frontend/src/lib/`. API record validation and notification dispatch are separate from Express routes.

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
| `COOKIE_SECURE` | Optional override for the session cookie's Secure flag. Unset = Secure only in production behind the HTTPS proxy. On plain HTTP a Secure cookie is silently dropped and sync returns 401, so do not force this on without HTTPS in front of the API. |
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

## How entries sync between devices

There is no separate sync button to learn: sync is a consequence of signing in to the same server from each device.

1. Run the backend + PostgreSQL somewhere every device can reach (see Deployment). The API serves the built frontend itself in production, so each device just opens that one URL.
2. On the first device, open Settings → Self-hosted sync & account → Create an account. Registration locks after that first account, so this is your only account. Any records already on that device are merged up to the server on first sync.
3. On every other device, open the same URL, go to Settings, and sign in with the same email and password. The server workspace downloads; records that only existed on that device merge up additively.
4. From then on: edits save to IndexedDB immediately (works offline), queue as pending operations, and push to PostgreSQL when online and signed in. Other devices pick changes up on load/reload and when they reconnect. If the same record was changed on two devices, the server copy wins and the app says so.
5. The top bar shows the state honestly: `Local changes saved` (not signed in), `Pending changes`, or `Synced · N records verified`.

Requirements that bite if missed: the session cookie needs the page and API on the same origin (the production server does this) or `FRONTEND_ORIGIN` set exactly for a split deployment; and if browsers reach the API over plain HTTP, leave `COOKIE_SECURE` unset or the cookie is dropped and sync fails with 401 after a seemingly successful login.

## Deployment

Pick based on where the server should live; the app is one Node process plus PostgreSQL in all cases.

- **Your laptop + Cloudflare Tunnel (current design):** build the frontend, run the API with `NODE_ENV=production` and `TRUST_PROXY=true`, expose `127.0.0.1:3001` through a named tunnel + Cloudflare Access as described under Network access. Free, private, but sync/push pause while the laptop sleeps.
- **A small VPS (always on):** install Node 22 + Docker, clone the repo, `docker compose up -d postgres` in `backend/`, set `backend/.env` (strong `SESSION_SECRET`, `DATABASE_URL`, `FRONTEND_ORIGIN=https://your-domain`, `TRUST_PROXY=true` behind Caddy/Nginx with a Let's Encrypt certificate, or `COOKIE_SECURE=true` if Node terminates HTTPS itself), run `npm run migrate`, build the frontend, and run `npm start` under systemd/pm2. Point your domain at it. This is the option that makes phone sync and push reliable.
- **Managed PaaS (Railway/Render/Fly + managed Postgres):** same env vars; the platform's HTTPS + proxy means `TRUST_PROXY=true`. Watch free-tier sleep and database expiry — a sleeping API means delayed sync, and an expired free database means data loss, so keep the JSON/Postgres backups either way.

Do not deploy the frontend alone to a static host (Vercel/Netlify) and expect sync: without the API and PostgreSQL it is local-only per browser, exactly like opening it offline.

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

Frontend checks: `npm run lint`, `npm test`, and `npm run build` pass. Nine frontend unit tests cover finance calculations, Monday-first grid alignment, local date keys, recurrence, and unified calendar source projections. Backend checks: `npm run lint` and `npm test` pass; nine unit tests cover browser subscription payload validation, per-device retries, expired endpoints, and wallet allowlisting. Live PostgreSQL integration checks passed for health, registration/session auth, VAPID config, preferences, browser-shaped subscription persistence, duplicate upsert, two device subscriptions, HTTPS validation, unsubscribe, safe wallet sync, CVV rejection, scheduled notification persistence, and a transient delivery retry followed by success using an injected transport. Multi-device sync was verified 2026-12-27 with two browser profiles against PostgreSQL (local-first merge on sign-in, then both directions). Actual browser push delivery, offline reconnection, and conflict behavior remain untested.

## Current machine status and remaining limits

- PostgreSQL 17 is running locally in Docker on `127.0.0.1:5432`; migrations 001–004 are applied. `backend/.env` contains newly generated local-only database, session, and VAPID secrets and is ignored by Git. The API is running on `127.0.0.1:3001`.
- Auth, session cookies, preference endpoints, wallet allowlisting, and job scheduling were exercised against that database. No test account or test records were retained.
- IndexedDB remains available as the local cache and pending operation queue. Signed-in online workspaces use PostgreSQL as the server authority.
- If the laptop server is off, already-open devices retain their local cached data and can queue changes. Devices without a local cache cannot fetch the workspace until the server returns. Pending changes are sent on reconnect.
- Recurrence is stored on dated financial records but does not generate future months. Add each month’s expected/received income and debt entry to keep historical reports accurate when amounts change.
- Calendar month, week, and day views project events, tasks, reminders, projects, goals, courses, and dated finance records from their original collections. Edit, drag reschedule, completion, and confirmed deletion target the original record. Web Push has a per-device queue and bounded retry logic; device receipt and click behavior still need a real browser subscription.
- The production build completed without a chunk-size warning. Browser UI automation was unavailable because the computer-use browser host did not start.

## UI/UX

The interface uses larger readable text, stronger muted-text contrast, visible keyboard focus, larger touch targets, collapsible Home lower widgets, a shorter Finance Overview with detailed charts under Reports, proper edit/trash icons, collection sorting/density/bulk selection with remembered filters, a Calendar Agenda view, grouped editor sections with sticky actions, a mobile quick-add button and bottom-sheet More menu, and reduced-motion/reduced-transparency support. The desktop dock remains icon-only.

## Logo

The GudzzOS mark is the Glass G: layered gray glass panels around a white G on a dark rounded square, matching the glassmorphism interface. It is used in the dock, header, loading mark, favicon, PWA icons and Apple touch icon, generated from the same artwork at build time.

Mobile editors hide the floating quick-add button while a form, search or More menu is open, centre within the viewport, and give buttons enough padding so labels do not touch their edges.

The encrypted card vault can fill the add-card form from a camera photo using on-device OCR. The image is processed locally, never uploaded or stored, the parsed number must pass checksum validation, and the user confirms the fields before encryption. CVV is still never collected.

Mobile uses one contextual floating + action per page instead of repeated New/Create buttons, compact filter/sort controls, and no density toggle, keeping pages calmer and easier to scan.

Collection and Finance pages show only a few primary tabs, with the rest under a compact More picker; tab bars scroll smoothly with snap. The card vault scanner is live: hold the card in the camera frame, frames are read on-device, and the frame lights green when a checksum-valid number is picked up before the form is filled for confirmation.

Live scanning crops to the card frame, upscales, and cycles normal/inverted/threshold OCR passes with different page-segmentation modes, merging expiry/holder across attempts; Capture now forces a deeper multi-pass read and a torch toggle appears when the camera supports it.

The scanner overlay is compact (status pill plus one small control row) so the card stays visible; Chrome's native on-device TextDetector is tried first when available, with OCR passes including a rotated pass as fallback.

Scanner passes start with the embossed number band (digits-only, single-line OCR) before full-card passes, photo scan uses the same multi-pass sequence, and implausible expiry years or garbage holder names are rejected instead of filling the form.

All selectors are custom GudzzOS glass menus (no native select), tabs are centred with All first, Finance Overview carries cash-flow/spending/forecast/budget charts, and the mobile + is a speed dial (create + go-to pages, turns to X, tucks into the corner when idle) while the bottom dock keeps only Home/Tasks/Calendar/Notes.
