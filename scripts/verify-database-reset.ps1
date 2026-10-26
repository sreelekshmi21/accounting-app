# Verifies the database reset-on-reinstall behaviour in an isolated temp folder.
# Bundles scripts/verify-database-reset.ts with esbuild and runs it with
# Electron's Node runtime (needed for the Electron-ABI better-sqlite3 build).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
  $bundle = Join-Path $root 'out\verify-database-reset.js'
  & (Join-Path $root 'node_modules\.bin\esbuild.cmd') 'scripts/verify-database-reset.ts' `
    --bundle --platform=node --format=cjs --target=node20 `
    --external:better-sqlite3 --external:electron `
    "--outfile=$bundle" --log-level=warning
  if ($LASTEXITCODE -ne 0) { throw 'esbuild failed' }

  $env:ELECTRON_RUN_AS_NODE = '1'
  & (Join-Path $root 'node_modules\.bin\electron.cmd') $bundle
  $code = $LASTEXITCODE
  Remove-Item Env:ELECTRON_RUN_AS_NODE
  exit $code
} finally {
  Pop-Location
}
