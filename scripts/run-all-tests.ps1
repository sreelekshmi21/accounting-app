$tests = Get-ChildItem -Path src/test-*.ts | Select-Object -ExpandProperty FullName
$failed = @()
$passed = 0

foreach ($t in $tests) {
  $name = Split-Path $t -Leaf
  Write-Host "Running $name ... " -NoNewline
  $out = powershell -ExecutionPolicy Bypass -File scripts/run-ts-test.ps1 $t 2>&1
  if ($LASTEXITCODE -eq 0) {
    Write-Host "PASS" -ForegroundColor Green
    $passed++
  } else {
    Write-Host "FAIL" -ForegroundColor Red
    $failed += $name
  }
}

Write-Host "`n===================================="
Write-Host "TOTAL: $passed / $($tests.Count) PASSED"
if ($failed.Count -gt 0) {
  Write-Host "FAILED: $($failed -join ', ')" -ForegroundColor Red
  exit 1
} else {
  Write-Host "ALL 26 TESTS PASSED!" -ForegroundColor Green
  exit 0
}

