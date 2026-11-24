<#
  Prepares a git WORKTREE for a parallel agent. Run from the worktree root:
      powershell.exe -NoProfile -File scripts/agent-setup.ps1 -Name attendance

  - copies the (gitignored) .env files from the main checkout
  - junctions node_modules (root and apps/api) to the main checkout's, so no per-worktree install is needed
    (a junction is a directory link: instant, zero disk).
  - generates the Prisma client into this worktree
  - creates a private database erp_test_<Name> and applies all migrations to it (scripts/agent-db.sh)

  IMPORTANT: in a worktree set up this way NEVER run `pnpm` (install, add, exec, run ...): pnpm may decide node_modules
  is stale and try to rebuild the SHARED directory. Call the binaries directly instead, from apps/api:
      .\node_modules\.bin\tsc.cmd --noEmit
      .\node_modules\.bin\eslint.cmd src test
      .\node_modules\.bin\prisma.cmd <command>
      $env:TEST_DB='erp_test_<Name>'; .\node_modules\.bin\jest.cmd --runInBand --silent <path>
  (from Git Bash the same binaries are ./node_modules/.bin/tsc, ./node_modules/.bin/jest, ...)
  Use -OwnInstall only for work that must change dependencies (then the worktree keeps its own node_modules and you
  may run pnpm normally).
#>
param(
  [Parameter(Mandatory = $true)][string]$Name,
  [string]$Main = 'E:\5. Infinicodex\Git Repo\erp-platform',
  [switch]$OwnInstall
)
$ErrorActionPreference = 'Stop'
$wt = (Get-Location).Path
if (-not (Test-Path (Join-Path $wt 'apps\api\package.json'))) { throw "Run this from the worktree root (apps/api not found in $wt)" }
if ((Resolve-Path $wt).Path -eq (Resolve-Path $Main).Path) { throw 'Refusing to run in the main checkout' }

Copy-Item (Join-Path $Main '.env') (Join-Path $wt '.env') -Force
Copy-Item (Join-Path $Main 'apps\api\.env') (Join-Path $wt 'apps\api\.env') -Force

if ($OwnInstall) {
  Write-Host 'Own install requested: run pnpm install yourself (this worktree keeps its own node_modules).'
} else {
  foreach ($rel in @('node_modules', 'apps\api\node_modules')) {
    $link = Join-Path $wt $rel
    $target = Join-Path $Main $rel
    if (Test-Path $link) { Write-Host "exists: $rel"; continue }
    New-Item -ItemType Junction -Path $link -Target $target | Out-Null
    Write-Host "linked $rel"
  }
}

Push-Location (Join-Path $wt 'apps\api')
try { & (Join-Path (Get-Location).Path 'node_modules\.bin\prisma.cmd') generate } finally { Pop-Location }

& 'sh' (Join-Path $wt 'scripts/agent-db.sh') $Name
Write-Host "Worktree ready for database erp_test_$Name"
