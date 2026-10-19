# Comprehensive test suite for standalone tally_import.exe
$ErrorActionPreference = "Continue"

$exePath = "F:\accounting-app\python\dist\tally_import.exe"
if (-not (Test-Path $exePath)) {
    Write-Error "tally_import.exe not found at $exePath"
    exit 1
}

Write-Host "Testing standalone tally_import.exe..." -ForegroundColor Cyan
$testsPassed = 0
$testsTotal = 0

function Assert-Test($name, $condition) {
    global:testsTotal++
    if ($condition) {
        Write-Host "  [PASS] $name" -ForegroundColor Green
        global:testsPassed++
    } else {
        Write-Host "  [FAIL] $name" -ForegroundColor Red
    }
}

# 1. Missing file test
$testsTotal++
$outMissing = & $exePath "F:\non_existent_file_12345.xlsx" 2>&1 | Out-String
$jsonMissing = $null
try { $jsonMissing = $outMissing | ConvertFrom-Json } catch {}
if ($LASTEXITCODE -ne 0 -or ($jsonMissing -and $jsonMissing.success -eq $false)) {
    Write-Host "  [PASS] Missing file returns error JSON" -ForegroundColor Green
    $testsPassed++
} else {
    Write-Host "  [FAIL] Missing file did not return error JSON" -ForegroundColor Red
}

# 2. Invalid/corrupted file test (empty txt file renamed to xlsx)
$testsTotal++
$tempInvalid = [System.IO.Path]::GetTempFileName() + ".xlsx"
Set-Content -Path $tempInvalid -Value "This is definitely not an excel file"
$outInvalid = & $exePath $tempInvalid 2>&1 | Out-String
$jsonInvalid = $null
try { $jsonInvalid = $outInvalid | ConvertFrom-Json } catch {}
if ($jsonInvalid -and $jsonInvalid.success -eq $false) {
    Write-Host "  [PASS] Corrupted file handled gracefully with JSON error" -ForegroundColor Green
    $testsPassed++
} else {
    Write-Host "  [FAIL] Corrupted file did not return success=false" -ForegroundColor Red
}
Remove-Item -Force $tempInvalid -ErrorAction SilentlyContinue

# 3. Valid file with spaces and Unicode in filename
$testsTotal++
$genScript = "F:\accounting-app\scratch\generate_test_excel.py"
@'
import openpyxl
wb = openpyxl.Workbook()
ws = wb.active
ws.title = "Trial Balance"
ws.append(["Tally Trial Balance Report", "", "", ""])
ws.append(["1-Apr-2024 to 31-Mar-2025", "", "", ""])
ws.append(["Particulars", "Group", "Debit", "Credit"])
ws.append(["Cash in Hand", "Cash-in-hand", 5000.0, 0.0])
ws.append(["Bank Account", "Bank Accounts", 15000.0, 0.0])
ws.append(["Capital Account", "Capital Account", 0.0, 20000.0])
ws.append(["Total", "", 20000.0, 20000.0])
wb.save(r"F:\accounting-app\scratch\Test Space & Unicode 測試.xlsx")
'@ | Set-Content -Path $genScript -Encoding UTF8

python $genScript
Remove-Item -Force $genScript -ErrorAction SilentlyContinue

$unicodePath = "F:\accounting-app\scratch\Test Space & Unicode 測試.xlsx"
if (Test-Path $unicodePath) {
    $outUnicode = & $exePath $unicodePath 2>&1 | Out-String
    $jsonUnicode = $null
    try { $jsonUnicode = $outUnicode | ConvertFrom-Json } catch {}
    if ($jsonUnicode -and $jsonUnicode.success -eq $true -and $jsonUnicode.ledgers.Count -eq 3) {
        Write-Host "  [PASS] Valid file with spaces and Unicode parsed correctly (3 ledgers detected)" -ForegroundColor Green
        $testsPassed++
    } else {
        Write-Host "  [FAIL] Unicode and spaces file failed to parse" -ForegroundColor Red
        Write-Host $outUnicode
    }
    Remove-Item -Force $unicodePath -ErrorAction SilentlyContinue
} else {
    Write-Host "  [SKIP] Could not create test Unicode file" -ForegroundColor Yellow
}

# 4. Test execution from path containing spaces (copy exe to temp folder with spaces)
$testsTotal++
$tempDirWithSpace = Join-Path $env:TEMP "Accounting App Test Dir"
if (-not (Test-Path $tempDirWithSpace)) { New-Item -ItemType Directory -Path $tempDirWithSpace | Out-Null }
$copiedExe = Join-Path $tempDirWithSpace "tally_import.exe"
Copy-Item $exePath $copiedExe -Force

$outFromSpace = & $copiedExe --help 2>&1 | Out-String
if ($outFromSpace -match "Tally Trial Balance Import Engine") {
    Write-Host "  [PASS] Executable runs successfully from directory containing spaces" -ForegroundColor Green
    $testsPassed++
} else {
    Write-Host "  [FAIL] Executable failed when run from directory with spaces" -ForegroundColor Red
}
Remove-Item -Recurse -Force $tempDirWithSpace -ErrorAction SilentlyContinue

Write-Host "`nTest Results: $testsPassed / $testsTotal tests passed" -ForegroundColor Cyan
if ($testsPassed -eq $testsTotal) {
    exit 0
} else {
    exit 1
}
