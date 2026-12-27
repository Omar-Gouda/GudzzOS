<#
.SYNOPSIS
  Start GudzzOS for daily use: PostgreSQL (Docker), the production API
  (which also serves the built frontend), and the Cloudflare Tunnel.
  Each long-running process gets its own window so logs stay visible.

.EXAMPLE
  powershell -ExecutionPolicy RemoteSigned -File deploy\start.ps1
  powershell -ExecutionPolicy RemoteSigned -File deploy\start.ps1 -TunnelName gudzzos -SkipTunnel
#>
param(
    [string]$TunnelName = 'gudzzos',
    [switch]$SkipTunnel,
    # Free route, no domain needed: expose via Tailscale Serve instead of
    # Cloudflare Tunnel. Private to your own devices (not the public web).
    [switch]$Tailscale
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$backend = Join-Path $root 'backend'
$frontendDist = Join-Path $root 'frontend\dist\index.html'

if (-not (Test-Path (Join-Path $backend '.env'))) {
    throw 'backend/.env missing. Run deploy\setup.ps1 -Domain <your-domain> first.'
}
if (-not (Test-Path $frontendDist)) {
    throw 'frontend/dist missing. Run deploy\setup.ps1 first (or: npm --prefix frontend run build).'
}

& docker compose --project-directory $backend -f (Join-Path $backend 'docker-compose.yml') up -d postgres
if ($LASTEXITCODE -ne 0) { throw 'docker compose up failed. Is Docker Desktop running?' }

# API window (production: serves frontend/dist + /api on 127.0.0.1:3001)
Start-Process powershell -ArgumentList @(
    '-NoExit', '-Command',
    "Set-Location '$backend'; `$host.UI.RawUI.WindowTitle = 'GudzzOS API'; npm start"
)

# Wait for health before starting the tunnel so the first request succeeds.
$healthy = $false
foreach ($attempt in 1..30) {
    try {
        $health = Invoke-RestMethod -Uri 'http://127.0.0.1:3001/api/health' -TimeoutSec 2
        if ($health.status -eq 'online') { $healthy = $true; break }
    } catch { Start-Sleep -Seconds 1 }
}
if (-not $healthy) {
    throw 'API did not become healthy on http://127.0.0.1:3001/api/health. Check the GudzzOS API window.'
}
Write-Output 'API healthy: http://127.0.0.1:3001 (local)'

if ($Tailscale) {
    if (-not (Get-Command tailscale -ErrorAction SilentlyContinue)) {
        throw 'tailscale not found. Install from https://tailscale.com/download and sign in on this laptop and your phone.'
    }
    & tailscale serve --bg 3001
    if ($LASTEXITCODE -ne 0) { throw 'tailscale serve failed. Run: tailscale status (are you signed in? is HTTPS enabled for the tailnet?)' }
    & tailscale serve status
    Write-Output 'Open the https://<laptop>.<tailnet>.ts.net address above on any device signed in to your tailnet.'
} elseif (-not $SkipTunnel) {
    if (-not (Get-Command cloudflared -ErrorAction SilentlyContinue)) {
        throw 'cloudflared not found. Install: winget install Cloudflare.cloudflared (see deploy\README.md).'
    }
    Start-Process powershell -ArgumentList @(
        '-NoExit', '-Command',
        "`$host.UI.RawUI.WindowTitle = 'GudzzOS Tunnel'; cloudflared tunnel run $TunnelName"
    )
    Write-Output "Tunnel '$TunnelName' starting in its own window."
}
Write-Output 'GudzzOS is up. Stop with deploy\stop.ps1 (or close the API/Tunnel windows).'
