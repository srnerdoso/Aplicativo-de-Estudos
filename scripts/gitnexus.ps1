<#
.SYNOPSIS
    Executes GitNexus CLI tools inside an isolated, read-only, networkless Docker container.

.DESCRIPTION
    Wrapper for `docker-compose -f docker-compose.gitnexus.yml run --rm -T gitnexus <args...>`.
    - Project workspace is mounted strictly read-only (`:ro`).
    - Local `.env` file is masked with `/dev/null`.
    - Index database (LadybugDB) and global registry persist in the `gitnexus_studyapp_data` volume.
    - All Linux capabilities are dropped (`cap_drop: ALL`), rootfs is read-only, and network is disabled (`network_mode: none`).

.EXAMPLE
    .\scripts\gitnexus.ps1 analyze
    .\scripts\gitnexus.ps1 status
    .\scripts\gitnexus.ps1 query "UnitOfWork transaction commit" -l 5
    .\scripts\gitnexus.ps1 context Discipline -l 5
    .\scripts\gitnexus.ps1 impact Discipline --depth 2 --summary-only
    .\scripts\gitnexus.ps1 trace createProductionCompositionRoot SqliteSubjectRepository
    .\scripts\gitnexus.ps1 cypher "MATCH (c:Class) RETURN c.name AS name LIMIT 10"
    .\scripts\gitnexus.ps1 detect-changes --scope all
    .\scripts\gitnexus.ps1 check --cycles --json
#>
[CmdletBinding(PositionalBinding = $false)]
param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$GitNexusArgs
)

$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
$ComposeFile = Join-Path $RepoRoot 'docker-compose.gitnexus.yml'

if (-not (Test-Path -LiteralPath $ComposeFile)) {
    Write-Error "Compose file not found at: $ComposeFile"
    exit 1
}

if (-not $GitNexusArgs -or $GitNexusArgs.Count -eq 0) {
    $GitNexusArgs = @('--help')
}

# Prefer `docker-compose` binary if available, fallback to `docker compose`
if (Get-Command 'docker-compose' -ErrorAction SilentlyContinue) {
    & docker-compose -f $ComposeFile run --rm -T gitnexus @GitNexusArgs
    exit $LASTEXITCODE
} else {
    & docker compose -f $ComposeFile run --rm -T gitnexus @GitNexusArgs
    exit $LASTEXITCODE
}
