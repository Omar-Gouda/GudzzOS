# Deploy GudzzOS on your laptop + Cloudflare Tunnel

Result: `https://gudzzos.your-domain.com` works from your phone and any
browser, protected by Cloudflare Access (your login + MFA) and GudzzOS's
own account. PostgreSQL and the API stay on your laptop; nothing is
exposed directly to the internet. Sync and push pause while the laptop
sleeps — devices keep working offline and catch up on reconnect.

## Prerequisites

- Node.js 22 LTS, Docker Desktop (running, Linux engine)
- A domain whose DNS is managed by Cloudflare (free plan is fine).
  No domain yet? Register one at Cloudflare Registrar or any registrar,
  then add it to Cloudflare and switch its nameservers. A subdomain like
  `gudzzos.example.com` is all GudzzOS needs.
- `cloudflared`: `winget install Cloudflare.cloudflared`

## 1. Set up the app (once)

From the repo root, in PowerShell:

```powershell
powershell -ExecutionPolicy RemoteSigned -File deploy\setup.ps1 -Domain gudzzos.example.com
```

This generates `backend/.env` with fresh secrets (never committed),
installs dependencies, builds the frontend, generates Web Push (VAPID)
keys, starts PostgreSQL in Docker, and applies migrations. Re-running
it is safe; it never overwrites `.env`.

## 2. Create the tunnel (once)

```powershell
cloudflared tunnel login
cloudflared tunnel create gudzzos
cloudflared tunnel route dns gudzzos gudzzos.example.com
```

`create` prints a tunnel ID and writes credentials to
`C:\Users\<you>\.cloudflared\<tunnel-id>.json`. Create
`C:\Users\<you>\.cloudflared\config.yml`:

```yaml
tunnel: gudzzos
credentials-file: C:\Users\<you>\.cloudflared\<tunnel-id>.json
ingress:
  - hostname: gudzzos.example.com
    service: http://127.0.0.1:3001
  - service: http_status:404
```

Keep the credentials file on the laptop only. Never commit it.

## 3. Lock it with Cloudflare Access (once, before first use)

In the Cloudflare dashboard → Zero Trust → Access → Applications →
Add an application → Self-hosted:

- Application domain: `gudzzos.example.com`
- Policy: Allow → Include → Emails → your email only
- Require an MFA method for your identity provider, and pick a session
  lifetime you are comfortable with (e.g. 24 hours)

Access is the outer lock; GudzzOS's own login stays on as the inner one.
Do not skip this step — without it, anyone who finds the hostname gets
the GudzzOS login page (still password-protected, but why offer it).

## 4. Run it (daily)

```powershell
powershell -ExecutionPolicy RemoteSigned -File deploy\start.ps1
```

Starts PostgreSQL, the production API (serves the frontend + `/api` on
`127.0.0.1:3001`), waits for `/api/health`, then runs the tunnel.
Stop with `deploy\stop.ps1`.

Optional autostart: Task Scheduler → Create Task → trigger "At log on"
→ action `powershell.exe -ExecutionPolicy RemoteSigned -File D:\GudzzOS\deploy\start.ps1`,
with "Run only when user is logged on". Docker Desktop must also be set
to start at login.

## 5. First sign-in and adding devices

1. Open `https://gudzzos.example.com`, pass Cloudflare Access.
2. Settings → Self-hosted sync & account → **Create an account**
   (password ≥ 12 characters). Registration locks after this account.
   Records already in that browser merge up to the server.
3. On your phone/other devices: open the same URL, pass Access, sign in
   with the same email/password in Settings. Entries sync both ways
   from then on; the top bar shows `Synced · N records verified`.
4. Notifications (optional, per device): Settings → Device
   notifications → Enable on this device → Send test notification.

## Updating

```powershell
git pull
npm --prefix frontend install; npm --prefix frontend run build
npm --prefix backend install; npm --prefix backend run migrate
powershell -ExecutionPolicy RemoteSigned -File deploy\stop.ps1
powershell -ExecutionPolicy RemoteSigned -File deploy\start.ps1
```

## Troubleshooting

- **Login seems to work but sync says 401:** the session cookie was
  dropped. Behind the tunnel, `backend/.env` must have
  `NODE_ENV=production` and `TRUST_PROXY=true` (setup.ps1 writes both),
  and you must open the HTTPS hostname, not `http://127.0.0.1:3001`,
  from other devices. Do not set `COOKIE_SECURE=true` for plain-HTTP use.
- **`502` from Cloudflare:** tunnel is up but the API is not. Check the
  GudzzOS API window and `http://127.0.0.1:3001/api/health` locally.
- **Access loop / wrong account:** clear cookies for the hostname, or
  check the Access policy includes the exact email you sign in with.
- **Phone shows old data:** pull to reload; sync runs on load, on
  reconnect, and after edits. `Pending changes` in the top bar means
  the laptop/API was unreachable when you edited.
- **Backups:** `backend\backup.ps1` (PostgreSQL dump) plus Settings →
  Export backup (JSON). Copy both off the laptop periodically.
