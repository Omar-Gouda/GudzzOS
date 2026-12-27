<#
.SYNOPSIS
  Stop the GudzzOS API and tunnel windows. PostgreSQL keeps running in
  Docker (restart: unless-stopped) unless -StopDatabase is given.
  Data is never deleted by this script.
#>
param([switch]$StopDatabase)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$backend = Join-Path $root 'backend'

Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force
# Only the API node process (its command line runs backend/src/server.js).
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
    Where-Object { $_.CommandLine -match 'src[\\/]server\.js' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Write-Output 'API and tunnel stopped.'

if ($StopDatabase) {
    & docker compose --project-directory $backend -f (Join-Path $backend 'docker-compose.yml') stop postgres
    Write-Output 'PostgreSQL container stopped (data volume kept).'
}
