# Runs the Pester tests for the OneDrive review-export script.
# No cloud access; temporary fixture directories only.
#
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/run-onedrive-export-tests.ps1
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

$module = Get-Module -ListAvailable Pester | Sort-Object Version -Descending | Select-Object -First 1
if (-not $module) {
  Write-Error "Pester is not installed. Install with: Install-Module Pester -Scope CurrentUser -Force"
  exit 2
}
Import-Module Pester -RequiredVersion $module.Version -Force

$testFile = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) "..\tests\onedrive-export.tests.ps1"
$testFile = (Resolve-Path $testFile).Path

$result = Invoke-Pester -Script $testFile -PassThru
Write-Output ("PASSED=" + $result.PassedCount)
Write-Output ("FAILED=" + $result.FailedCount)

if ($result.FailedCount -gt 0) {
  exit 1
}
exit 0
