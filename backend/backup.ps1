$ErrorActionPreference = 'Stop'
$backendDirectory = Split-Path -Parent $MyInvocation.MyCommand.Path
$backupDirectory = Join-Path $backendDirectory 'backups'
$backupName = 'gudzzos-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.dump'
$containerPath = '/tmp/' + $backupName
$localPath = Join-Path $backupDirectory $backupName

New-Item -ItemType Directory -Force -Path $backupDirectory | Out-Null
& docker compose --project-directory $backendDirectory -f (Join-Path $backendDirectory 'docker-compose.yml') exec -T postgres pg_dump -U gudzzos -d gudzzos -Fc -f $containerPath
if ($LASTEXITCODE -ne 0) { throw 'pg_dump failed; no backup was copied.' }
& docker cp ('gudzzos-postgres:' + $containerPath) $localPath
if ($LASTEXITCODE -ne 0) { throw 'docker cp failed; the container backup remains in /tmp.' }
Write-Output "Backup created: $localPath"
