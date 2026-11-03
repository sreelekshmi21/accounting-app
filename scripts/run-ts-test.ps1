# Runs a standalone TypeScript test file (e.g. src/test-*.ts) with Electron's
# Node runtime so the Electron-ABI better-sqlite3 binary can be loaded.
# Usage: powershell -ExecutionPolicy Bypass -File scripts/run-ts-test.ps1 src/test-trading-closing-stock-routing.ts
param([Parameter(Mandatory = $true)][string]$TestFile)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
  $name = [System.IO.Path]::GetFileNameWithoutExtension($TestFile)
  $bundle = Join-Path $root "out\tests\$name.js"
  & (Join-Path $root 'node_modules\.bin\esbuild.cmd') $TestFile `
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

