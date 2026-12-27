<#
.SYNOPSIS
  One-time GudzzOS laptop setup: checks prerequisites, creates backend/.env
  with generated secrets, installs dependencies, builds the frontend,
  starts PostgreSQL, and applies migrations.

.EXAMPLE
  powershell -ExecutionPolicy RemoteSigned -File deploy\setup.ps1 -Domain gudzzos.example.com

.NOTES
  Safe to re-run: an existing backend/.env is never overwritten, and
  migrations are additive. Secrets are generated on this machine and
  never leave it.
#>
param(
    [Parameter(Mandatory = $true)]
    [string]$Domain
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$backend = Join-Path $root 'backend'
$frontend = Join-Path $root 'frontend'

function Assert-Command($name, $hint) {
    if (-not (Get-Command $name -ErrorAction SilentlyContinue)) {
        throw "$name not found. $hint"
    }
}
Assert-Command node 'Install Node.js 22 LTS from https://nodejs.org'
Assert-Command npm 'npm ships with Node.js; reinstall Node.js 22 LTS.'
Assert-Command docker 'Install Docker Desktop and start it (Linux engine).'
if (-not (Get-Command cloudflared -ErrorAction SilentlyContinue)) {
    Write-Warning 'cloudflared not found yet. Install it before deploy\start.ps1: winget install Cloudflare.cloudflared'
}
& docker info *> $null
if ($LASTEXITCODE -ne 0) { throw 'Docker is installed but not running. Start Docker Desktop first.' }

# --- backend/.env (generated once, never overwritten) -----------------------
$envFile = Join-Path $backend '.env'
if (Test-Path $envFile) {
    Write-Output 'backend/.env already exists; keeping it.'
} else {
    $secret = { node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))" }
    $postgresPassword = & $secret
    $sessionSecret = & $secret
    @"
NODE_ENV=production
PORT=3001
DATABASE_URL=postgres://gudzzos:$postgresPassword@127.0.0.1:5432/gudzzos
POSTGRES_PASSWORD=$postgresPassword
SESSION_SECRET=$sessionSecret
FRONTEND_ORIGIN=https://$Domain
ALLOW_REGISTRATION=true
TRUST_PROXY=true
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VAPID_SUBJECT=mailto:you@$Domain
"@ | Set-Content -Path $envFile -Encoding ascii
    Write-Output 'Created backend/.env with generated secrets (git-ignored).'
}

# --- dependencies + frontend build -------------------------------------------
Push-Location $backend; try { npm install; if ($LASTEXITCODE -ne 0) { throw 'backend npm install failed' } } finally { Pop-Location }
Push-Location $frontend; try {
    npm install; if ($LASTEXITCODE -ne 0) { throw 'frontend npm install failed' }
    npm run build; if ($LASTEXITCODE -ne 0) { throw 'frontend build failed' }
} finally { Pop-Location }

# --- VAPID keys for Web Push (only if not already set) ------------------------
$envText = Get-Content $envFile -Raw
if ($envText -match 'VAPID_PUBLIC_KEY=\s*(\r?\n|$)') {
    Push-Location $backend
    try {
        $keys = npx web-push generate-vapid-keys --json | ConvertFrom-Json
        $envText = $envText -replace 'VAPID_PUBLIC_KEY=.*', "VAPID_PUBLIC_KEY=$($keys.publicKey)"
        $envText = $envText -replace 'VAPID_PRIVATE_KEY=.*', "VAPID_PRIVATE_KEY=$($keys.privateKey)"
        Set-Content -Path $envFile -Value $envText -Encoding ascii -NoNewline
        Write-Output 'Generated VAPID keys into backend/.env.'
    } finally { Pop-Location }
}

# --- PostgreSQL + migrations ---------------------------------------------------
& docker compose --project-directory $backend -f (Join-Path $backend 'docker-compose.yml') up -d postgres
if ($LASTEXITCODE -ne 0) { throw 'docker compose up failed' }
Write-Output 'Waiting for PostgreSQL...'
$ready = $false
foreach ($attempt in 1..30) {
    & docker compose --project-directory $backend -f (Join-Path $backend 'docker-compose.yml') exec -T postgres pg_isready -U gudzzos -d gudzzos *> $null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 2
}
if (-not $ready) { throw 'PostgreSQL did not become ready in 60s. Check: docker compose -f backend\docker-compose.yml logs postgres' }
Push-Location $backend; try { npm run migrate; if ($LASTEXITCODE -ne 0) { throw 'migrations failed' } } finally { Pop-Location }

Write-Output ''
Write-Output 'Setup complete. Next:'
Write-Output '  1. Create the Cloudflare Tunnel + Access app (deploy\README.md, steps 2-3).'
Write-Output '  2. Run deploy\start.ps1'
Write-Output "  3. Open https://$Domain, create your account in Settings, then sign in on your other devices."
