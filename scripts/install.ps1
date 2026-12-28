# VocalHive installer for Windows PowerShell.
# Usage: powershell -ExecutionPolicy Bypass -File scripts/install.ps1 [-Dev | -Prod] [-Force] [-Help]
param(
  [switch]$Dev,
  [switch]$Prod,
  [switch]$Force,
  [switch]$Help
)

$ErrorActionPreference = 'Stop'

function Show-Usage {
  Write-Host 'Usage: scripts/install.ps1 [-Dev | -Prod] [-Force] [-Help]'
  Write-Host ''
  Write-Host '  -Dev     Start only postgres, redis, minio and mailpit (local development).'
  Write-Host '  -Prod    Start the full production Compose stack (default).'
  Write-Host '  -Force   Regenerate .env secrets, even when .env already exists.'
  Write-Host '  -Help    Show this help.'
  Write-Host ''
  Write-Host 'The installer is safe to re-run. It never resets data.'
}

function Fail([string]$Message) {
  Write-Error $Message
  exit 1
}

function Read-EnvFile {
  $map = @{}
  if (Test-Path .env) {
    Get-Content .env | ForEach-Object {
      if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') {
        $value = $matches[2].Trim()
        if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'")))) {
          $value = $value.Substring(1, $value.Length - 2)
        }
        $map[$matches[1]] = $value
      }
    }
  }
  return $map
}

if ($Help) {
  Show-Usage
  exit 0
}

try { Get-Command node -ErrorAction Stop | Out-Null } catch { Fail 'Missing required tool: node. Install Node.js 22 or newer and run the installer again.' }
$nodeMajor = 0
try { $nodeMajor = [int](& node -p "Number(process.versions.node.split('.')[0])") } catch { $nodeMajor = 0 }
if ($nodeMajor -lt 22) { Fail "Node.js 22 or newer is required (found $(node --version))." }

try { Get-Command pnpm -ErrorAction Stop | Out-Null } catch { Fail 'Missing required tool: pnpm. Install pnpm 9 or newer and run the installer again.' }
$pnpmVersion = (& pnpm --version)
$pnpmMajor = 0
try { $pnpmMajor = [int]("$pnpmVersion".Split('.')[0]) } catch { $pnpmMajor = 0 }
if ($pnpmMajor -lt 9) { Fail "pnpm 9 or newer is required (found $pnpmVersion)." }

try { Get-Command docker -ErrorAction Stop | Out-Null } catch { Fail 'Missing required tool: docker. Install Docker Desktop with Compose v2.' }
& docker compose version *> $null
if ($LASTEXITCODE -ne 0) { Fail "Docker Compose v2 is required (the 'docker compose' command failed)." }

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = Split-Path -Parent $scriptDir
Set-Location $rootDir

$envExisted = Test-Path .env
$applyForceAfter = $false
if (-not $envExisted -or -not $Force) {
  & node scripts/setup-env.mjs --quiet
  if ($LASTEXITCODE -ne 0) { Fail 'setup-env failed.' }
} else {
  # Defer -Force until after the installed check so a completed system is never modified.
  $applyForceAfter = $true
}

$composeArgs = @('compose')
$dev = [bool]$Dev
if ($dev) {
  $composeArgs += @('-f', 'docker-compose.dev.yml')
  Write-Host 'Starting development infrastructure (postgres, redis, minio, mailpit)...'
} else {
  Write-Host 'Starting the production Compose stack...'
}

& docker @composeArgs up -d
if ($LASTEXITCODE -ne 0) { Fail 'docker compose up failed.' }

$waitArgs = @('scripts/wait-for-health.mjs')
if ($dev) { $waitArgs += @('--file', 'docker-compose.dev.yml') }
& node @waitArgs
if ($LASTEXITCODE -ne 0) { Fail 'Not all services became healthy before the timeout.' }

$envMap = Read-EnvFile

$webUrl = if ($envMap.ContainsKey('WEB_URL') -and $envMap['WEB_URL']) { $envMap['WEB_URL'] } else { 'http://localhost:3000' }
$webUrl = $webUrl.TrimEnd('/')

$installed = ''
try {
  $installed = (& docker @composeArgs exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT value FROM app_settings WHERE key = ''installed'' LIMIT 1;"' 2>$null | Out-String).Trim()
} catch {
  $installed = ''
}

if ($installed -eq 'true') {
  if ($applyForceAfter) {
    Write-Host 'Installation is already complete. -Force did not change .env.'
  }
  Write-Host 'Already installed.'
  Write-Host "Login: $webUrl/login"
  exit 0
}

if ($applyForceAfter) {
  Write-Host 'Regenerating .env secrets (-Force)...'
  & node scripts/setup-env.mjs --quiet --force
  if ($LASTEXITCODE -ne 0) { Fail 'setup-env failed.' }
  Write-Host 'Warning: -Force changes database and Redis passwords in .env; an existing PostgreSQL data volume keeps its old password.'
  & docker @composeArgs up -d
  if ($LASTEXITCODE -ne 0) { Fail 'docker compose up failed.' }
  & node @waitArgs
  if ($LASTEXITCODE -ne 0) { Fail 'Not all services became healthy before the timeout.' }
  $envMap = Read-EnvFile
  $webUrl = if ($envMap.ContainsKey('WEB_URL') -and $envMap['WEB_URL']) { $envMap['WEB_URL'] } else { 'http://localhost:3000' }
  $webUrl = $webUrl.TrimEnd('/')
}

$setupToken = if ($envMap.ContainsKey('SETUP_TOKEN')) { $envMap['SETUP_TOKEN'] } else { '' }
if ([string]::IsNullOrWhiteSpace($setupToken) -or $setupToken.StartsWith('replace-with')) {
  Fail 'SETUP_TOKEN is missing or still a placeholder in .env. Run: node scripts/setup-env.mjs --force'
}

Write-Host ''
Write-Host 'VocalHive is ready for installation.'
Write-Host "Setup token: $setupToken  (also written to .setup-token with mode 0600)"
Write-Host "Open the Installation Wizard: $webUrl/setup?token=$setupToken"
Write-Host ''
Write-Host 'Next steps:'
if ($dev) {
  Write-Host '  1. Start the API and web app locally with: pnpm dev'
  Write-Host '  2. Open the wizard URL above and complete the 9 setup steps.'
} else {
  Write-Host '  1. Open the wizard URL above and complete the 9 setup steps.'
}
Write-Host '  2. In step 3, run the database migrations.'
Write-Host '  3. In step 6, create the first Super Admin account.'
Write-Host "  4. After step 9, sign in at $webUrl/login and remove .setup-token from the host."
