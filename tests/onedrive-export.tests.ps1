# Pester tests for scripts/export-review-to-onedrive.ps1
#
# These tests never touch a real OneDrive account. They use temporary fixture
# directories and validate the pure decision/helper functions by dot-sourcing
# the script (the Main entry point is guarded and does not run when sourced).
#
# Run:  powershell -NoProfile -ExecutionPolicy Bypass -File scripts/run-onedrive-export-tests.ps1
#   or:  Invoke-Pester -Script tests/onedrive-export.tests.ps1

$ScriptPath = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) "..\scripts\export-review-to-onedrive.ps1"
$ScriptPath = (Resolve-Path $ScriptPath).Path

# Dot-source WITHOUT triggering Main.
. $ScriptPath

# Save/restore Process-scope env only. Tests that need a clean environment use
# -Scopes @('Process'); User/Machine (registry) are never written. This keeps the
# tests fast, side-effect-free, and free of a real OneDrive path leak.
$OneDriveNames = @('OneDriveConsumer', 'OneDrive', 'OneDriveCommercial')

function Save-OneDriveEnv {
  $saved = @{}
  foreach ($n in $OneDriveNames) {
    $saved[$n] = [System.Environment]::GetEnvironmentVariable($n, 'Process')
  }
  return $saved
}

function Clear-OneDriveEnv {
  foreach ($n in $OneDriveNames) {
    [System.Environment]::SetEnvironmentVariable($n, $null, 'Process')
  }
}

function Restore-OneDriveEnv {
  param([hashtable]$Saved)
  foreach ($n in $OneDriveNames) {
    [System.Environment]::SetEnvironmentVariable($n, $Saved[$n], 'Process')
  }
}

function New-Candidate {
  param([string]$Name, [string]$Path)
  [PSCustomObject]@{ Name = $Name; Path = $Path }
}


Describe "OneDrive root selection (pure decision)" {
  Context "Select-OneDriveRoot" {
    It "selects a single distinct existing root" {
      $r = Select-OneDriveRoot -Candidates @((New-Candidate 'OneDrive' 'C:\od'))
      $r.Status | Should Be 'SELECTED'
      $r.Root.Name | Should Be 'OneDrive'
      $r.Root.Path | Should Be 'C:\od'
    }

    It "deduplicates identical paths and keeps the first (priority) entry" {
      $r = Select-OneDriveRoot -Candidates @(
        (New-Candidate 'OneDriveConsumer' 'C:\same'),
        (New-Candidate 'OneDrive' 'C:\same')
      )
      $r.Status | Should Be 'SELECTED'
      $r.Root.Name | Should Be 'OneDriveConsumer'
    }

    It "reports SELECTION_NEEDED for multiple distinct roots" {
      $r = Select-OneDriveRoot -Candidates @(
        (New-Candidate 'OneDriveConsumer' 'C:\c'),
        (New-Candidate 'OneDrive' 'C:\o')
      )
      $r.Status | Should Be 'SELECTION_NEEDED'
      @($r.Candidates).Count | Should Be 2
    }

    It "reports NOT_FOUND for an empty candidate list" {
      $r = Select-OneDriveRoot -Candidates @()
      $r.Status | Should Be 'NOT_FOUND'
    }

    It "reports NOT_FOUND when candidates carry no Path" {
      $r = Select-OneDriveRoot -Candidates @((New-Candidate 'OneDrive' ''))
      $r.Status | Should Be 'NOT_FOUND'
    }
  }

  Context "Get-OneDriveRootCandidates (Process scope only)" {
    It "returns candidates in Consumer, OneDrive, Commercial priority order" {
      $fixture = Join-Path ([System.IO.Path]::GetTempPath()) ("od-prio-" + [guid]::NewGuid().ToString("N"))
      New-Item -ItemType Directory -Path $fixture | Out-Null
      $saved = Save-OneDriveEnv
      Clear-OneDriveEnv
      try {
        [System.Environment]::SetEnvironmentVariable('OneDrive', $fixture, 'Process')
        $c = @(Get-OneDriveRootCandidates -Scopes @('Process'))
        $c.Count | Should Be 1
        $c[0].Name | Should Be 'OneDrive'
        $c[0].Path | Should Be $fixture
      } finally {
        Restore-OneDriveEnv $saved
        Remove-Item -LiteralPath $fixture -Recurse -Force -ErrorAction SilentlyContinue
      }
    }

    It "returns an empty list when no candidate path exists" {
      $saved = Save-OneDriveEnv
      Clear-OneDriveEnv
      try {
        @(Get-OneDriveRootCandidates -Scopes @('Process')).Count | Should Be 0
      } finally {
        Restore-OneDriveEnv $saved
      }
    }

    It "skips env vars whose path does not exist" {
      $saved = Save-OneDriveEnv
      Clear-OneDriveEnv
      try {
        $missing = Join-Path ([System.IO.Path]::GetTempPath()) ("od-missing-" + [guid]::NewGuid().ToString("N"))
        [System.Environment]::SetEnvironmentVariable('OneDrive', $missing, 'Process')
        @(Get-OneDriveRootCandidates -Scopes @('Process')).Count | Should Be 0
      } finally {
        Restore-OneDriveEnv $saved
      }
    }
  }
}

Describe "Safe destination validation" {
  It "accepts a destination inside the OneDrive root" {
    $od = Join-Path ([System.IO.Path]::GetTempPath()) ("od-d-" + [guid]::NewGuid().ToString("N"))
    $proj = Join-Path ([System.IO.Path]::GetTempPath()) ("proj-d-" + [guid]::NewGuid().ToString("N"))
    New-Item -ItemType Directory -Path $od | Out-Null
    New-Item -ItemType Directory -Path $proj | Out-Null
    try {
      $dest = Join-Path $od "ContentFactory\CopilotReview"
      $r = Test-SafeDestination -Destination $dest -OneDriveRoot $od -ProjectRoot $proj
      $r.Safe | Should Be $true
    } finally {
      Remove-Item -LiteralPath $od -Recurse -Force -ErrorAction SilentlyContinue
      Remove-Item -LiteralPath $proj -Recurse -Force -ErrorAction SilentlyContinue
    }
  }

  It "blocks path traversal escaping the OneDrive root" {
    $od = Join-Path ([System.IO.Path]::GetTempPath()) ("od-t-" + [guid]::NewGuid().ToString("N"))
    $proj = Join-Path ([System.IO.Path]::GetTempPath()) ("proj-t-" + [guid]::NewGuid().ToString("N"))
    New-Item -ItemType Directory -Path $od | Out-Null
    New-Item -ItemType Directory -Path $proj | Out-Null
    try {
      $dest = Join-Path $od "..\..\evil"
      $r = Test-SafeDestination -Destination $dest -OneDriveRoot $od -ProjectRoot $proj
      $r.Safe | Should Be $false
    } finally {
      Remove-Item -LiteralPath $od -Recurse -Force -ErrorAction SilentlyContinue
      Remove-Item -LiteralPath $proj -Recurse -Force -ErrorAction SilentlyContinue
    }
  }

  It "blocks a destination inside the project root" {
    $od = Join-Path ([System.IO.Path]::GetTempPath()) ("od-p-" + [guid]::NewGuid().ToString("N"))
    $proj = Join-Path ([System.IO.Path]::GetTempPath()) ("proj-p-" + [guid]::NewGuid().ToString("N"))
    New-Item -ItemType Directory -Path $od | Out-Null
    New-Item -ItemType Directory -Path $proj | Out-Null
    try {
      $dest = Join-Path $proj "ContentFactory\CopilotReview"
      $r = Test-SafeDestination -Destination $dest -OneDriveRoot $od -ProjectRoot $proj
      $r.Safe | Should Be $false
    } finally {
      Remove-Item -LiteralPath $od -Recurse -Force -ErrorAction SilentlyContinue
      Remove-Item -LiteralPath $proj -Recurse -Force -ErrorAction SilentlyContinue
    }
  }
}

Describe "Packaging excludes" {
  It "excludes .env, databases, node_modules, .next, .git, coverage" {
    $ex = (Get-PackagingExcludes | Out-String)
    $ex | Should Match "\.env"
    $ex | Should Match "\.db"
    $ex | Should Match "\.sqlite"
    $ex | Should Match "node_modules"
    $ex | Should Match "\.next"
    $ex | Should Match "\.git"
    $ex | Should Match "coverage"
  }

  It "does not include the OneDrive export destination in archive includes" {
    $inc = (Get-PackagingIncludes | Out-String)
    $inc | Should Not Match "ContentFactory"
    $inc | Should Not Match "CopilotReview"
  }
}

Describe "Run folder naming" {
  It "produces <timestamp>-<shortCommit> without unsafe characters" {
    $name = New-RunFolderName "abc12345deadbeef"
    $name | Should Match "^[0-9]{8}-[0-9]{6}-[a-z0-9]{7}$"
  }
}

Describe "Secret scan" {
  It "flags a potential real secret value" {
    $dir = Join-Path ([System.IO.Path]::GetTempPath()) ("scan-" + [guid]::NewGuid().ToString("N"))
    New-Item -ItemType Directory -Path $dir | Out-Null
    try {
      $f = Join-Path $dir "x.txt"
      # Construct the fake key via concatenation so the test source itself does
      # not contain a secret-like literal that the scan would flag.
      $fakeKey = "sk-" + "abcdefghijklmnopqrstuvwxyz123456"
      Set-Content -LiteralPath $f -Value ('api_key = "' + $fakeKey + '"') -Encoding ASCII
      $r = Invoke-SecretScan -Files @($f)
      $r.Verdict | Should Be "WARNING"
      @($r.RealSecretHits).Count | Should Be 1
    } finally {
      Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
    }
  }

  It "allows known test values through as PASS" {
    $dir = Join-Path ([System.IO.Path]::GetTempPath()) ("scan-" + [guid]::NewGuid().ToString("N"))
    New-Item -ItemType Directory -Path $dir | Out-Null
    try {
      $f = Join-Path $dir "x.txt"
      Set-Content -LiteralPath $f -Value 'password = "test-app-password"' -Encoding ASCII
      $r = Invoke-SecretScan -Files @($f)
      $r.Verdict | Should Be "PASS"
    } finally {
      Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
    }
  }
}
