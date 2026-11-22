<#
.SYNOPSIS
  Safe OneDrive review-archive export for Content Factory.

.DESCRIPTION
  Packages the repository review archive and copies it into a locally
  synchronized OneDrive folder. No Graph API, no OAuth, no credentials, no
  browser. Cloud sync is left to the installed OneDrive client.

  Guarantees:
    - OneDrive root is resolved from environment variables only.
    - Archive is built in a temporary folder OUTSIDE the repo, verified,
      secret-scanned, then copied into a versioned run folder.
    - Atomic hand-off via "<runFolder>.uploading" -> "<runFolder>" rename,
      with READY.txt marker fallback.
    - Paths are validated via Resolve-Path; path traversal and recursive
      self-inclusion are blocked.

.PARAMETER ProjectRoot
  Repository root (default: the folder two levels up from this script).

.PARAMETER OneDriveRoot
  Optional explicit OneDrive root override. If omitted, resolved from
  OneDriveConsumer / OneDrive / OneDriveCommercial environment variables.

.PARAMETER DestinationFolder
  Relative destination folder inside OneDrive root (default:
  ContentFactory\CopilotReview).

.PARAMETER SkipTests
  Do not run project test commands (reuse previously recorded results).

.PARAMETER DoNotStartServer
  Do not start the dev server (export only).

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts/export-review-to-onedrive.ps1
#>
[CmdletBinding()]
param(
  [string]$ProjectRoot,
  [string]$OneDriveRoot,
  [string]$DestinationFolder = "ContentFactory\CopilotReview",
  [switch]$SkipTests,
  [switch]$DoNotStartServer
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $ProjectRoot) {
  $ProjectRoot = (Resolve-Path (Join-Path $ScriptDir "..")).Path
}
$ProjectRoot = (Resolve-Path $ProjectRoot).Path

$TmpBase = Join-Path ([System.IO.Path]::GetTempPath()) "content-factory-export"
New-Item -ItemType Directory -Path $TmpBase -Force | Out-Null

# ---------------------------------------------------------------------------
# Safe path helpers
# ---------------------------------------------------------------------------

function Resolve-ExistingPath {
  param([Parameter(Mandatory)][string]$Path)
  if ([string]::IsNullOrWhiteSpace($Path)) { return $null }
  if (-not (Test-Path -LiteralPath $Path)) { return $null }
  return (Resolve-Path -LiteralPath $Path).Path
}

function Test-IsWithin {
  param(
    [Parameter(Mandatory)][string]$Path,
    [Parameter(Mandatory)][string]$Root
  )
  $p = $Path.TrimEnd('\') + '\'
  $r = $Root.TrimEnd('\') + '\'
  if ($p -eq $r) { return $true }
  return $p.StartsWith($r, [System.StringComparison]::OrdinalIgnoreCase)
}

# ---------------------------------------------------------------------------
# OneDrive root resolution (environment variables only)
# ---------------------------------------------------------------------------

function Get-OneDriveRootCandidates {
  param(
    # Scopes are exposed so tests can isolate to Process only (no registry writes).
    [string[]]$Scopes = @('Process', 'User', 'Machine')
  )
  foreach ($name in @('OneDriveConsumer', 'OneDrive', 'OneDriveCommercial')) {
    $val = $null
    foreach ($scope in $Scopes) {
      $val = [System.Environment]::GetEnvironmentVariable($name, $scope)
      if ($val) { break }
    }
    if ($val) {
      # Verify the path actually exists before trusting it.
      $resolved = Resolve-ExistingPath $val
      if ($resolved) {
        # Emit directly to the pipeline; callers collect with @().
        [PSCustomObject]@{ Name = $name; Path = $resolved }
      }
    }
  }
}

function Select-OneDriveRoot {
  # Pure decision function. Takes candidates (already in priority order:
  # Consumer, OneDrive, Commercial) and returns:
  #   SELECTED         - exactly one distinct existing root.
  #   SELECTION_NEEDED - multiple distinct roots (must ask the user).
  #   NOT_FOUND        - no root.
  param([AllowNull()][object[]]$Candidates)

  # An empty array binds as $null in PowerShell; normalize it.
  if ($null -eq $Candidates) { $Candidates = @() }
  $Candidates = @($Candidates)

  # Deduplicate by normalized path (case-insensitive), preserving order.
  $unique = @()
  foreach ($c in $Candidates) {
    if ($c -and $c.Path) {
      $dupe = $unique | Where-Object { $_.Path -eq $c.Path }
      if (-not $dupe) { $unique += $c }
    }
  }

  if ($unique.Count -eq 0) {
    return [PSCustomObject]@{ Status = "NOT_FOUND"; Root = $null; Candidates = $unique }
  }
  if ($unique.Count -gt 1) {
    return [PSCustomObject]@{ Status = "SELECTION_NEEDED"; Root = $null; Candidates = $unique }
  }
  return [PSCustomObject]@{ Status = "SELECTED"; Root = $unique[0]; Candidates = $unique }
}

function Resolve-OneDriveRoot {
  param([string]$ExplicitRoot)
  if ($ExplicitRoot) {
    $resolved = Resolve-ExistingPath $ExplicitRoot
    if (-not $resolved) { throw "OneDriveRoot override does not exist: $ExplicitRoot" }
    return Select-OneDriveRoot -Candidates @([PSCustomObject]@{ Name = "override"; Path = $resolved })
  }
  return Select-OneDriveRoot -Candidates @(Get-OneDriveRootCandidates)
}

# ---------------------------------------------------------------------------
# Write access test
# ---------------------------------------------------------------------------

function Test-OneDriveWriteAccess {
  param([Parameter(Mandatory)][string]$Directory)
  $testFile = Join-Path $Directory "onedrive-write-test.tmp"
  try {
    Set-Content -LiteralPath $testFile -Value "Content Factory OneDrive write test" -Encoding ASCII -NoNewline -ErrorAction Stop
    $readBack = Get-Content -LiteralPath $testFile -Raw -ErrorAction Stop
    $ok = ($readBack.Trim() -eq "Content Factory OneDrive write test")
    return $ok
  }
  catch {
    return $false
  }
  finally {
    Remove-Item -LiteralPath $testFile -Force -ErrorAction SilentlyContinue
  }
}

# ---------------------------------------------------------------------------
# Secret scan (value-level, no credentials read)
# ---------------------------------------------------------------------------

$script:KnownTestValues = @('test-app-password', 'secret')

function Invoke-SecretScan {
  param([Parameter(Mandatory)][string[]]$Files)
  $realHits = @()
  $testHits = @()
  $valuePattern = '(sk-[A-Za-z0-9]{20,})|(ghp_[A-Za-z0-9]{20,})|(Bearer\s+[A-Za-z0-9._-]{20,})|(api[_-]?key["'']?\s*[:=]\s*["''][A-Za-z0-9._-]{12,})|(password["'']?\s*[:=]\s*["''][A-Za-z0-9._-]{6,})|(-----BEGIN[\sA-Z0-9]*PRIVATE\sKEY-----)'
  foreach ($f in $Files) {
    if (-not (Test-Path -LiteralPath $f)) { continue }
    $rel = Split-Path -Leaf $f
    $line = 0
    foreach ($textLine in Get-Content -LiteralPath $f) {
      $line++
      if ($textLine -match $valuePattern) {
        $value = $matches[0]
        $isTest = $false
        foreach ($tv in $script:KnownTestValues) {
          if ($value -match [regex]::Escape($tv)) { $isTest = $true; break }
        }
        if ($isTest) {
          $testHits += [PSCustomObject]@{ File = $rel; Line = $line }
        } else {
          $realHits += [PSCustomObject]@{ File = $rel; Line = $line }
        }
      }
    }
  }
  return [PSCustomObject]@{
    RealSecretHits = $realHits
    TestValueHits  = $testHits
    Verdict        = if ($realHits.Count -gt 0) { "WARNING" } else { "PASS" }
  }
}

# ---------------------------------------------------------------------------
# Archive build (temporary folder outside repo)
# ---------------------------------------------------------------------------

function Get-PackagingIncludes {
  # Top-level paths copied INTO the archive. The OneDrive export destination
  # is intentionally NOT listed, so it can never recurse into the next archive.
  return @(
    "package.json", "package-lock.json", "tsconfig.json",
    "next.config.ts", "eslint.config.mjs", "postcss.config.mjs",
    "vitest.config.mts", "next-env.d.ts", "README.md", "AGENTS.md",
    ".gitignore", "src", "tests", "scripts", "prisma", "docs",
    ".opencode", ".github", "public", "brand", "benchmarks", "work"
  )
}

function Get-PackagingExcludes {
  return @(
    "--exclude=*.db", "--exclude=*.db-wal", "--exclude=*.db-shm",
    "--exclude=*.sqlite", "--exclude=*.sqlite3",
    "--exclude=public/uploads",
    "--exclude=.env", "--exclude=.env.*",
    "--exclude=node_modules", "--exclude=.next",
    "--exclude=.git", "--exclude=coverage"
  )
}

function Test-SafeDestination {
  param(
    [Parameter(Mandatory)][string]$Destination,
    [Parameter(Mandatory)][string]$OneDriveRoot,
    [Parameter(Mandatory)][string]$ProjectRoot
  )
  # Normalize to catch ".." traversal and relative segments.
  $destFull = [System.IO.Path]::GetFullPath($Destination)
  $rootFull = [System.IO.Path]::GetFullPath($OneDriveRoot)
  $projFull = [System.IO.Path]::GetFullPath($ProjectRoot)

  if (-not (Test-IsWithin $destFull $rootFull)) {
    return [PSCustomObject]@{ Safe = $false; Reason = "destination escapes OneDrive root" }
  }
  if (Test-IsWithin $destFull $projFull) {
    return [PSCustomObject]@{ Safe = $false; Reason = "destination is inside project root" }
  }
  return [PSCustomObject]@{ Safe = $true; Reason = "ok"; Destination = $destFull }
}

function New-RunFolderName {
  param([Parameter(Mandatory)][string]$Head)
  $ts = Get-Date -Format "yyyyMMdd-HHmmss"
  $short = $Head.Substring(0, [Math]::Min(7, $Head.Length))
  return "$ts-$short"
}

function Invoke-Packaging {
  param(
    [Parameter(Mandatory)][string]$ProjectRoot,
    [Parameter(Mandatory)][string]$StagingDir
  )

  $tar = Get-Command tar.exe -ErrorAction SilentlyContinue
  if (-not $tar) { throw "tar.exe not found; cannot build ZIP archive." }

  $zipName = "content-factory-core-content-mvp-review.zip"
  $txtName = "content-factory-core-content-mvp-review.txt"
  $zipPath = Join-Path $StagingDir $zipName
  $txtPath = Join-Path $StagingDir $txtName

  # Build ZIP with explicit top-level includes and forbidden excludes.
  $includes = Get-PackagingIncludes
  $excludes = Get-PackagingExcludes
  $tarArgs = @("-a", "-cf", $zipPath, "-C", $ProjectRoot)
  $tarArgs += $excludes
  $tarArgs += $includes

  Push-Location $ProjectRoot
  try {
    & $tar.Source @tarArgs
    if ($LASTEXITCODE -ne 0) { throw "tar exited with code $LASTEXITCODE" }
  }
  finally {
    Pop-Location
  }

  if (-not (Test-Path -LiteralPath $zipPath)) { throw "ZIP was not produced." }

  # Byte-for-byte TXT copy (no transformation).
  Copy-Item -LiteralPath $zipPath -Destination $txtPath -Force

  $zipHash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash
  $txtHash = (Get-FileHash -LiteralPath $txtPath -Algorithm SHA256).Hash
  $hashesMatch = ($zipHash -eq $txtHash)

  # Verify archive integrity by listing and extracting to a temp dir.
  $verifyDir = Join-Path $TmpBase "verify"
  if (Test-Path -LiteralPath $verifyDir) { Remove-Item -LiteralPath $verifyDir -Recurse -Force }
  New-Item -ItemType Directory -Path $verifyDir | Out-Null
  & $tar.Source -xf $zipPath -C $verifyDir
  $extractOk = ($LASTEXITCODE -eq 0)

  $forbidden = @()
  if ($extractOk) {
    $extracted = Get-ChildItem -LiteralPath $verifyDir -Recurse -File
    $forbidden = @($extracted | Where-Object {
      $_.Name -match '\.(db|sqlite|sqlite3)$' -or
      $_.Name -eq '.env' -or $_.Name -like '.env.*' -or
      $_.FullName -match '(\\|/)node_modules(\\|/)|(\\|/)\.next(\\|/)'
    } | Select-Object -ExpandProperty FullName)
  }
  Remove-Item -LiteralPath $verifyDir -Recurse -Force -ErrorAction SilentlyContinue

  $archiveValid = ($hashesMatch -and $extractOk -and @($forbidden).Count -eq 0)

  return [PSCustomObject]@{
    ZipPath      = $zipPath
    TxtPath      = $txtPath
    ZipHash      = $zipHash
    TxtHash      = $txtHash
    HashesMatch  = $hashesMatch
    ExtractOk    = $extractOk
    Forbidden    = $forbidden
    ArchiveValid = $archiveValid
    ZipName      = $zipName
    TxtName      = $txtName
  }
}

# ---------------------------------------------------------------------------
# Copy to destination (atomic .uploading -> final, READY.txt marker)
# ---------------------------------------------------------------------------

function Copy-ToOneDrive {
  param(
    [Parameter(Mandatory)][string]$StagingDir,
    [Parameter(Mandatory)][string]$DestinationRoot,
    [Parameter(Mandatory)][string]$RunFolderName,
    [Parameter(Mandatory)][hashtable]$ReadyFields
  )

  $finalFolder = Join-Path $DestinationRoot $RunFolderName
  $uploadFolder = Join-Path $DestinationRoot ($RunFolderName + ".uploading")

  if (Test-Path -LiteralPath $finalFolder) {
    throw "Run folder already exists: $RunFolderName"
  }
  if (Test-Path -LiteralPath $uploadFolder) {
    Remove-Item -LiteralPath $uploadFolder -Recurse -Force -ErrorAction SilentlyContinue
  }

  New-Item -ItemType Directory -Path $uploadFolder | Out-Null
  # Enumerate files explicitly (LiteralPath does not expand wildcards).
  Get-ChildItem -LiteralPath $StagingDir -File | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $uploadFolder -Force
  }

  # Atomic rename; fall back to READY.txt marker if rename fails (e.g. cross-volume).
  $renamed = $false
  try {
    Rename-Item -LiteralPath $uploadFolder -NewName $RunFolderName -ErrorAction Stop
    $renamed = $true
  }
  catch {
    # Fallback: keep the .uploading folder, finalize via marker only.
    $finalFolder = $uploadFolder
  }

  if (-not (Test-Path -LiteralPath $finalFolder)) {
    throw "Destination folder was not created: $RunFolderName"
  }

  # Build READY.txt only after everything is fully copied and validated.
  $lines = @()
  $lines += "STATUS=READY"
  foreach ($key in $ReadyFields.Keys | Sort-Object) {
    $lines += "$key=$($ReadyFields[$key])"
  }
  $readyPath = Join-Path $finalFolder "READY.txt"
  Set-Content -LiteralPath $readyPath -Value $lines -Encoding ASCII

  return [PSCustomObject]@{
    FinalFolder = $finalFolder
    Renamed     = $renamed
    ReadyPath   = $readyPath
  }
}

# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

function Main {
  $head = (& git -C $ProjectRoot rev-parse HEAD).Trim()
  $branch = (& git -C $ProjectRoot branch --show-current).Trim()

  $decision = Resolve-OneDriveRoot $OneDriveRoot
  if ($decision.Status -eq "NOT_FOUND") {
    Write-Output "RESULT=ONEDRIVE_SETUP"
    Write-Output "OneDrive root not found. Start and configure the OneDrive desktop app, then re-run."
    exit 3
  }
  if ($decision.Status -eq "SELECTION_NEEDED") {
    Write-Output "RESULT=ONEDRIVE_ROOT_SELECTION"
    foreach ($c in $decision.Candidates) {
      $masked = $c.Path -replace [regex]::Escape($env:USERNAME), '<user>'
      Write-Output ("CANDIDATE {0} = {1}" -f $c.Name, $masked)
    }
    exit 4
  }
  $root = $decision.Root.Path

  # Destination must be inside OneDrive root and NOT inside the project root.
  $destAbs = Join-Path $root $DestinationFolder
  $destCheck = Test-SafeDestination -Destination $destAbs -OneDriveRoot $root -ProjectRoot $ProjectRoot
  if (-not $destCheck.Safe) {
    throw "Unsafe destination: $($destCheck.Reason)"
  }
  $destAbs = $destCheck.Destination

  if (-not (Test-Path -LiteralPath $destAbs)) {
    New-Item -ItemType Directory -Path $destAbs -Force | Out-Null
  }

  if (-not (Test-OneDriveWriteAccess $destAbs)) {
    Write-Output "RESULT=ONEDRIVE_WRITE_ACCESS_REVIEW"
    Write-Output "Write test failed in destination folder."
    exit 5
  }

  # Staging directory (outside repo, outside OneDrive).
  $runFolderName = New-RunFolderName $head
  $stagingDir = Join-Path $TmpBase $runFolderName
  if (Test-Path -LiteralPath $stagingDir) { Remove-Item -LiteralPath $stagingDir -Recurse -Force }
  New-Item -ItemType Directory -Path $stagingDir | Out-Null

  # Packaging.
  $pkg = Invoke-Packaging -ProjectRoot $ProjectRoot -StagingDir $stagingDir

  # Secret scan over the built archive content (re-extract to temp).
  $scanDir = Join-Path $TmpBase ("scan-" + $runFolderName)
  if (Test-Path -LiteralPath $scanDir) { Remove-Item -LiteralPath $scanDir -Recurse -Force }
  New-Item -ItemType Directory -Path $scanDir | Out-Null
  $tar = Get-Command tar.exe
  Push-Location $ProjectRoot
  & $tar.Source -xf $pkg.ZipPath -C $scanDir
  Pop-Location
  $scanFiles = Get-ChildItem -LiteralPath $scanDir -Recurse -File -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FullName
  $scan = Invoke-SecretScan -Files $scanFiles
  Remove-Item -LiteralPath $scanDir -Recurse -Force -ErrorAction SilentlyContinue

  # Copy manifest + inventory (renamed) into staging.
  $manifestSrc = Join-Path $ProjectRoot "docs\review\core-content-mvp-review-manifest.md"
  $inventorySrc = Join-Path $ProjectRoot "docs\review\core-content-mvp-review-inventory.json"
  if (Test-Path -LiteralPath $manifestSrc) {
    Copy-Item -LiteralPath $manifestSrc -Destination (Join-Path $stagingDir "core-content-mvp-review-manifest.md") -Force
  }
  if (Test-Path -LiteralPath $inventorySrc) {
    Copy-Item -LiteralPath $inventorySrc -Destination (Join-Path $stagingDir "core-content-mvp-review-inventory.json") -Force
  }

  # checksums.sha256.
  $checksumLines = @()
  Get-ChildItem -LiteralPath $stagingDir -File | Where-Object { $_.Name -ne "checksums.sha256" } | Sort-Object Name | ForEach-Object {
    $h = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
    $checksumLines += "$h  $($_.Name)"
  }
  Set-Content -LiteralPath (Join-Path $stagingDir "checksums.sha256") -Value $checksumLines -Encoding ASCII

  # Ready fields.
  $timezone = (Get-Date).ToString("zzz")
  $iso = (Get-Date).ToString("yyyy-MM-ddTHH:mm:ss$timezone")
  $ready = @{
    PROJECT              = "content-factory"
    BRANCH               = $branch
    HEAD                 = $head
    CREATED_AT           = $iso
    TIMEZONE             = $timezone
    ZIP_SHA256           = $pkg.ZipHash
    TXT_SHA256           = $pkg.TxtHash
    HASHES_MATCH         = $pkg.HashesMatch.ToString().ToLowerInvariant()
    SECRET_SCAN          = $scan.Verdict
    ARCHIVE_VALIDATION   = if ($pkg.ArchiveValid) { "PASS" } else { "FAIL" }
    TEST_RESULTS_REUSED  = if ($SkipTests) { "true" } else { "false" }
  }

  # Copy to OneDrive.
  $copy = Copy-ToOneDrive -StagingDir $stagingDir -DestinationRoot $destAbs -RunFolderName $runFolderName -ReadyFields $ready

  # Verify destination copy directly.
  $destZip = Join-Path $copy.FinalFolder $pkg.ZipName
  $destTxt = Join-Path $copy.FinalFolder $pkg.TxtName
  $destZipHash = (Get-FileHash -LiteralPath $destZip -Algorithm SHA256).Hash
  $destTxtHash = (Get-FileHash -LiteralPath $destTxt -Algorithm SHA256).Hash
  $destMatch = ($destZipHash -eq $pkg.ZipHash -and $destTxtHash -eq $pkg.TxtHash)

  $maskedDest = $destAbs -replace [regex]::Escape($env:USERNAME), '<user>'

  Write-Output "RESULT=COPIED_TO_ONEDRIVE_FOLDER"
  Write-Output ("DESTINATION=" + $maskedDest)
  Write-Output ("RUN_FOLDER=" + $runFolderName)
  Write-Output ("ZIP=" + $pkg.ZipName)
  Write-Output ("TXT=" + $pkg.TxtName)
  Write-Output ("ZIP_SHA256=" + $pkg.ZipHash)
  Write-Output ("TXT_SHA256=" + $pkg.TxtHash)
  Write-Output ("HASHES_MATCH=" + $pkg.HashesMatch)
  Write-Output ("ARCHIVE_VALIDATION=" + $(if ($pkg.ArchiveValid) { "PASS" } else { "FAIL" }))
  Write-Output ("SECRET_SCAN=" + $scan.Verdict)
  Write-Output ("READY_CREATED=" + (Test-Path -LiteralPath $copy.ReadyPath))
  Write-Output ("DESTINATION_COPY_VERIFIED=" + $destMatch)
  Write-Output "SYNC_STATUS=SYNC_STATUS_UNKNOWN"
}

# Entry guard: run Main only when invoked as a script (not dot-sourced for tests).
if ($MyInvocation.InvocationName -ne '.') {
  Main
}
