# Build script for Windows standalone tally_import.exe
$ErrorActionPreference = "Stop"

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host " Building Standalone Tally Importer (tally_import.exe)      " -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $ScriptDir

# Check Python availability
$pythonExe = $null
foreach ($cmd in @("python", "py", "python3")) {
    try {
        $ver = & $cmd --version 2>&1
        if ($LASTEXITCODE -eq 0) {
            $pythonExe = $cmd
            Write-Host "Found Python executable: $cmd ($ver)" -ForegroundColor Green
            break
        }
    } catch {}
}

if (-not $pythonExe) {
    Write-Error "Python 3.8+ is required to build tally_import.exe but was not found on PATH."
    exit 1
}

# Verify / install dependencies
Write-Host "`n[1/3] Ensuring required build dependencies..." -ForegroundColor Yellow
& $pythonExe -m pip install --upgrade pip
if ($LASTEXITCODE -ne 0) {
    Write-Error "Failed to upgrade pip."
    exit $LASTEXITCODE
}

& $pythonExe -m pip install -r requirements.txt pyinstaller
if ($LASTEXITCODE -ne 0) {
    Write-Error "Failed to install required Python dependencies."
    exit $LASTEXITCODE
}

# Clean previous build artifacts
Write-Host "`n[2/3] Cleaning previous build artifacts..." -ForegroundColor Yellow
if (Test-Path "dist") { Remove-Item -Recurse -Force "dist" }
if (Test-Path "build") { Remove-Item -Recurse -Force "build" }

# Build with PyInstaller using the spec file
Write-Host "`n[3/3] Compiling standalone executable with PyInstaller..." -ForegroundColor Yellow
& $pythonExe -m PyInstaller --clean --noconfirm tally_import.spec

if ($LASTEXITCODE -ne 0) {
    Write-Error "PyInstaller build failed with exit code $LASTEXITCODE"
    exit $LASTEXITCODE
}

$outputExe = Join-Path $ScriptDir "dist\tally_import.exe"
if (-not (Test-Path $outputExe)) {
    Write-Error "Build finished but output executable was not found at $outputExe"
    exit 1
}

$exeSize = (Get-Item $outputExe).Length / 1MB
Write-Host "`n============================================================" -ForegroundColor Green
Write-Host (" SUCCESS: Standalone executable created: {0} ({1:N2} MB)" -f $outputExe, $exeSize) -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Green

exit 0
