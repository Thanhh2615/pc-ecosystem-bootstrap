[CmdletBinding()]
param(
    [switch]$DryRun,
    [switch]$StageAndEncrypt,
    [switch]$RefreshManifests,
    [string]$OutDir = "",
    [string]$DataRoot = "D:"
)

$ErrorActionPreference = 'Stop'
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $Utf8NoBom
[Console]::OutputEncoding = $Utf8NoBom
$OutputEncoding = $Utf8NoBom

$RepoRoot = Split-Path -Parent $PSScriptRoot
$VaultSpecPath = Join-Path $RepoRoot "manifests\vault-spec.json"
if (-not (Test-Path -LiteralPath $VaultSpecPath)) {
    throw "Vault specification missing: $VaultSpecPath"
}

$SqliteHelper = Join-Path $RepoRoot "scripts\sqlite-slim-backup.py"
$DpapiHelper = Join-Path $RepoRoot "scripts\dpapi-oscrypt.ps1"
$VaultSpec = Get-Content -LiteralPath $VaultSpecPath -Raw -Encoding UTF8 | ConvertFrom-Json
$CleanDataRoot = $DataRoot.TrimEnd('\', '/')
$UserHome = $env:USERPROFILE.TrimEnd('\', '/')
$AppDataRoaming = $env:APPDATA.TrimEnd('\', '/')
$LocalAppData = $env:LOCALAPPDATA.TrimEnd('\', '/')

function Resolve-PythonExe {
    foreach ($cand in @("python", "python3", "C:\Python314\python.exe", "C:\Python313\python.exe", "C:\Python312\python.exe")) {
        $cmd = Get-Command $cand -ErrorAction SilentlyContinue
        if ($cmd) { return $cmd.Source }
        if (Test-Path -LiteralPath $cand) { return $cand }
    }
    return $null
}

$PythonExe = Resolve-PythonExe

function Resolve-SpecPath([string]$TemplatePath) {
    $res = $TemplatePath.Replace('{{USER_HOME}}', $UserHome)
    $res = $res.Replace('{{APPDATA}}', $AppDataRoaming)
    $res = $res.Replace('{{LOCALAPPDATA}}', $LocalAppData)
    $res = $res.Replace('{{DATA_ROOT}}', $CleanDataRoot)
    return $res
}

function Test-ExcludedName([string]$Name, [string[]]$Patterns) {
    if (-not $Patterns) { return $false }
    foreach ($pat in $Patterns) {
        if ($Name -like $pat) { return $true }
    }
    return $false
}

function Test-IsSqliteFile([string]$FilePath) {
    $ext = [IO.Path]::GetExtension($FilePath).ToLowerInvariant()
    if (@('.sqlite', '.sqlite3', '.db') -notcontains $ext) { return $false }
    try {
        $fs = [IO.File]::Open($FilePath, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete)
        try {
            if ($fs.Length -lt 16) { return $false }
            $hdr = New-Object byte[] 16
            $read = $fs.Read($hdr, 0, 16)
            if ($read -lt 16) { return $false }
            $magic = [System.Text.Encoding]::ASCII.GetString($hdr, 0, 15)
            return ($magic -ceq 'SQLite format 3' -and $hdr[15] -eq 0)
        } finally {
            $fs.Close()
        }
    } catch {
        return $false
    }
}

function Copy-FileSafe {
    param(
        [string]$Src,
        [string]$Dest,
        [bool]$SkipLocked = $false,
        [bool]$IsCritical = $false
    )
    $parent = Split-Path -Parent $Dest
    if ($parent -and (-not (Test-Path -LiteralPath $parent))) {
        New-Item -ItemType Directory -Path $parent -Force | Out-Null
    }

    if ($PythonExe -and (Test-Path -LiteralPath $SqliteHelper) -and (Test-IsSqliteFile $Src)) {
        $pyOut = & $PythonExe $SqliteHelper --src $Src --dest $Dest 2>&1
        if ($LASTEXITCODE -ne 0) {
            throw "sqlite-slim-backup.py failed for $($Src): $($pyOut -join "`n")"
        }
        return @{ Copied = $true; SkippedLocked = $false; Bytes = (Get-Item -LiteralPath $Dest -Force).Length }
    }

    try {
        Copy-Item -LiteralPath $Src -Destination $Dest -Force -ErrorAction Stop
        return @{ Copied = $true; SkippedLocked = $false; Bytes = (Get-Item -LiteralPath $Dest -Force).Length }
    } catch {
        try {
            $inStream = [IO.File]::Open($Src, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete)
            try {
                $outStream = [IO.File]::Create($Dest)
                try {
                    $inStream.CopyTo($outStream)
                } finally {
                    $outStream.Close()
                }
            } finally {
                $inStream.Close()
            }
            return @{ Copied = $true; SkippedLocked = $false; Bytes = (Get-Item -LiteralPath $Dest -Force).Length }
        } catch {
            if (Test-Path -LiteralPath $Dest) { Remove-Item -LiteralPath $Dest -Force -ErrorAction SilentlyContinue }
            if ($SkipLocked -and (-not $IsCritical)) {
                [Console]::Error.WriteLine("[WARN] Skipped locked non-critical file: $Src")
                return @{ Copied = $false; SkippedLocked = $true; Bytes = 0L }
            }
            throw
        }
    }
}

function Copy-Or-MeasureFilteredTree {
    param(
        [string]$SourceDir,
        [string]$DestDir,
        [string[]]$Excludes,
        [int]$MaxSingleFileMB = 200,
        [bool]$CopyFiles = $false,
        [bool]$SkipLocked = $false,
        [bool]$IsCritical = $false
    )
    $stats = @{ Files = 0; Bytes = 0L; SkippedLarge = 0; SkippedLocked = 0; LockedPaths = @() }
    if (-not (Test-Path -LiteralPath $SourceDir)) { return $stats }

    $item = Get-Item -LiteralPath $SourceDir -Force
    if (-not $item.PSIsContainer) {
        $sizeMB = $item.Length / 1MB
        if ($sizeMB -gt $MaxSingleFileMB) {
            $stats.SkippedLarge = 1
            return $stats
        }
        if ($CopyFiles) {
            $resCopy = Copy-FileSafe -Src $SourceDir -Dest $DestDir -SkipLocked $SkipLocked -IsCritical $IsCritical
            if ($resCopy.SkippedLocked) {
                $stats.SkippedLocked = 1
                $stats.LockedPaths = @($SourceDir)
            } else {
                $stats.Files = 1
                $stats.Bytes = $resCopy.Bytes
            }
        } else {
            $stats.Files = 1
            $stats.Bytes = $item.Length
        }
        return $stats
    }

    $entries = Get-ChildItem -LiteralPath $SourceDir -Force -ErrorAction SilentlyContinue
    foreach ($entry in $entries) {
        if (Test-ExcludedName -Name $entry.Name -Patterns $Excludes) { continue }
        $childSrc = $entry.FullName
        $childDest = Join-Path $DestDir $entry.Name

        if ($entry.PSIsContainer) {
            if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
            $sub = Copy-Or-MeasureFilteredTree -SourceDir $childSrc -DestDir $childDest -Excludes $Excludes -MaxSingleFileMB $MaxSingleFileMB -CopyFiles $CopyFiles -SkipLocked $SkipLocked -IsCritical $IsCritical
            $stats.Files += $sub.Files
            $stats.Bytes += $sub.Bytes
            $stats.SkippedLarge += $sub.SkippedLarge
            $stats.SkippedLocked += $sub.SkippedLocked
            if ($sub.LockedPaths.Count -gt 0) { $stats.LockedPaths += $sub.LockedPaths }
        } else {
            if (($entry.Length / 1MB) -gt $MaxSingleFileMB) {
                $stats.SkippedLarge += 1
                continue
            }
            if ($CopyFiles) {
                $resCopy = Copy-FileSafe -Src $childSrc -Dest $childDest -SkipLocked $SkipLocked -IsCritical $IsCritical
                if ($resCopy.SkippedLocked) {
                    $stats.SkippedLocked += 1
                    $stats.LockedPaths += $childSrc
                } else {
                    $stats.Files += 1
                    $stats.Bytes += $resCopy.Bytes
                }
            } else {
                $stats.Files += 1
                $stats.Bytes += $entry.Length
            }
        }
    }
    return $stats
}

function Invoke-VaultCryptoWithPassphrase {
    param(
        [string]$CryptoCliPath,
        [string[]]$CliArgs,
        [string]$Passphrase
    )
    $nodeCmd = (Get-Command node -ErrorAction Stop).Source
    $quoted = @($CryptoCliPath) + $CliArgs | ForEach-Object {
        '"' + ($_ -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"'
    }
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $nodeCmd
    $psi.Arguments = ($quoted -join ' ')
    $psi.UseShellExecute = $false
    $psi.RedirectStandardInput = $true
    $psi.RedirectStandardOutput = $false
    $psi.RedirectStandardError = $false

    $bytes = $Utf8NoBom.GetBytes($Passphrase)
    $proc = [System.Diagnostics.Process]::Start($psi)
    try {
        $proc.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
        $proc.StandardInput.BaseStream.Flush()
        $proc.StandardInput.BaseStream.Close()
        $proc.WaitForExit()
        return $proc.ExitCode
    } finally {
        if ($null -ne $bytes -and $bytes.Length -gt 0) { [Array]::Clear($bytes, 0, $bytes.Length) }
        $proc.Dispose()
    }
}

$AutoCreatedOutDir = $false
if (-not $OutDir) {
    $OutDir = Join-Path ([IO.Path]::GetTempPath()) ("pceb-vault-out-" + [Guid]::NewGuid().ToString("N").Substring(0, 8))
    $AutoCreatedOutDir = $true
}
if (-not (Test-Path -LiteralPath $OutDir)) {
    New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
}

$DoCopy = (-not $DryRun) -and [bool]$StageAndEncrypt
$StageSecretsDir = Join-Path $OutDir "_stage_secrets"
$StagePortableDir = Join-Path $OutDir "_stage_portable"

try {
    $secretsBytes = 0L
    $secretsFiles = 0
    $secretsBreakdown = @()
    $allLockedPaths = @()

    foreach ($group in $VaultSpec.secretsVault.items) {
        $srcRoot = Resolve-SpecPath $group.source
        $groupBytes = 0L
        $groupFiles = 0
        $groupSkippedLarge = 0
        $groupSkippedLocked = 0
        $unslimmedBytes = 0L
        $excludes = @()
        if ($group.exclude) { $excludes = @($group.exclude) }
        $skipLocked = [bool]$group.skipLockedFiles
        $criticalSet = @()
        if ($group.criticalIncludes) { $criticalSet = @($group.criticalIncludes) }

        if (Test-Path -LiteralPath $srcRoot) {
            foreach ($inc in @($group.include)) {
                $isCrit = ($criticalSet -contains $inc)
                if ($inc -eq "*") {
                    $destTarget = Join-Path $StageSecretsDir $group.archiveRel
                    $res = Copy-Or-MeasureFilteredTree -SourceDir $srcRoot -DestDir $destTarget -Excludes $excludes -MaxSingleFileMB 50 -CopyFiles $DoCopy -SkipLocked $skipLocked -IsCritical $isCrit
                } else {
                    $subSrc = Join-Path $srcRoot ($inc -replace '/', '\')
                    $subDest = Join-Path (Join-Path $StageSecretsDir ($group.archiveRel -replace '/', '\')) ($inc -replace '/', '\')
                    $res = Copy-Or-MeasureFilteredTree -SourceDir $subSrc -DestDir $subDest -Excludes $excludes -MaxSingleFileMB 50 -CopyFiles $DoCopy -SkipLocked $skipLocked -IsCritical $isCrit
                }
                $groupBytes += $res.Bytes
                $groupFiles += $res.Files
                $groupSkippedLarge += $res.SkippedLarge
                $groupSkippedLocked += $res.SkippedLocked
                if ($res.LockedPaths.Count -gt 0) { $allLockedPaths += $res.LockedPaths }
            }

            if ($group.latestFiles) {
                foreach ($lf in $group.latestFiles) {
                    $lfDir = Join-Path $srcRoot ($lf.dir -replace '/', '\')
                    if (-not (Test-Path -LiteralPath $lfDir)) { continue }
                    $latest = Get-ChildItem -LiteralPath $lfDir -Filter $lf.pattern -File -Force -ErrorAction SilentlyContinue |
                        Sort-Object LastWriteTimeUtc, Name -Descending |
                        Select-Object -First 1
                    if ($latest) {
                        if (($latest.Length / 1MB) -gt 50) {
                            $groupSkippedLarge += 1
                            continue
                        }
                        if ($DoCopy) {
                            $lfDest = Join-Path (Join-Path (Join-Path $StageSecretsDir ($group.archiveRel -replace '/', '\')) ($lf.dir -replace '/', '\')) $latest.Name
                            $resCopy = Copy-FileSafe -Src $latest.FullName -Dest $lfDest -SkipLocked $skipLocked -IsCritical $false
                            if ($resCopy.SkippedLocked) {
                                $groupSkippedLocked += 1
                                $allLockedPaths += $latest.FullName
                            } else {
                                $groupFiles += 1
                                $groupBytes += $resCopy.Bytes
                            }
                        } else {
                            $groupFiles += 1
                            $groupBytes += $latest.Length
                        }
                    }
                }
            }

            if ($group.sqliteSlimBackups) {
                foreach ($sb in $group.sqliteSlimBackups) {
                    $relWin = $sb.file -replace '/', '\'
                    $dbSrc = Join-Path $srcRoot $relWin
                    if (-not (Test-Path -LiteralPath $dbSrc)) { continue }
                    $rawBytes = (Get-Item -LiteralPath $dbSrc -Force).Length
                    $unslimmedBytes += $rawBytes
                    if ($DoCopy) {
                        if (-not $PythonExe -or (-not (Test-Path -LiteralPath $SqliteHelper))) {
                            throw "Python and scripts/sqlite-slim-backup.py are required for sqliteSlimBackups ($dbSrc)"
                        }
                        $dbDest = Join-Path (Join-Path $StageSecretsDir ($group.archiveRel -replace '/', '\')) $relWin
                        $pyArgs = @($SqliteHelper, "--src", $dbSrc, "--dest", $dbDest, "--json")
                        foreach ($tbl in @($sb.pruneTables)) {
                            if ($tbl) {
                                $pyArgs += "--prune-table"
                                $pyArgs += [string]$tbl
                            }
                        }
                        foreach ($kv in @($sb.pruneKv)) {
                            if ($kv) {
                                $pyArgs += "--prune-kv"
                                $pyArgs += "$($kv.table):$($kv.column):$($kv.value)"
                            }
                        }
                        $slimOut = & $PythonExe @pyArgs 2>&1
                        if ($LASTEXITCODE -ne 0) {
                            throw "sqlite-slim-backup.py failed for $($dbSrc): $($slimOut -join "`n")"
                        }
                        if (-not (Test-Path -LiteralPath $dbDest)) {
                            throw "sqlite-slim-backup.py did not produce expected file: $dbDest"
                        }
                        $groupFiles += 1
                        $groupBytes += (Get-Item -LiteralPath $dbDest -Force).Length
                    } else {
                        $estCap = [long]([double]$sb.estimatedSlimMB * 1MB)
                        $estBytes = if ($estCap -gt 0 -and $rawBytes -gt $estCap) { $estCap } else { $rawBytes }
                        $groupFiles += 1
                        $groupBytes += $estBytes
                    }
                }
            }
        }

        $secretsBytes += $groupBytes
        $secretsFiles += $groupFiles
        $entryReport = [ordered]@{
            id = $group.id
            files = $groupFiles
            rawMB = [math]::Round($groupBytes / 1MB, 2)
            skippedLarge = $groupSkippedLarge
            skippedLocked = $groupSkippedLocked
        }
        if ($unslimmedBytes -gt 0) {
            $entryReport.unslimmedSourceMB = [math]::Round($unslimmedBytes / 1MB, 2)
        }
        $secretsBreakdown += $entryReport
    }

    $dpapiTargets = 0
    if ($VaultSpec.secretsVault.dpapiOscryptExports) {
        foreach ($exp in $VaultSpec.secretsVault.dpapiOscryptExports) {
            $srcLs = Resolve-SpecPath $exp.sourceLocalState
            if (Test-Path -LiteralPath $srcLs) {
                $dpapiTargets += 1
                if ($DoCopy) {
                    if (-not (Test-Path -LiteralPath $DpapiHelper)) {
                        throw "Missing DPAPI helper script: $DpapiHelper"
                    }
                    $destKey = Join-Path $StageSecretsDir ($exp.archiveRelKey -replace '/', '\')
                    $dpOut = & powershell -NoProfile -ExecutionPolicy Bypass -File $DpapiHelper -Action Export -LocalStatePath $srcLs -PortableKeyOut $destKey 2>&1
                    if ($LASTEXITCODE -ne 0) {
                        throw "dpapi-oscrypt Export failed for $($srcLs): $($dpOut -join "`n")"
                    }
                    $secretsFiles += 1
                }
            }
        }
    }

    $portableBytes = 0L
    $portableFiles = 0
    $portableBreakdown = @()

    foreach ($bin in $VaultSpec.portableAssets.binaries) {
        $binSrc = Resolve-SpecPath $bin.source
        $binDest = Join-Path $StagePortableDir $bin.archiveRel
        $res = Copy-Or-MeasureFilteredTree -SourceDir $binSrc -DestDir $binDest -Excludes @() -MaxSingleFileMB 300 -CopyFiles $DoCopy
        $portableBytes += $res.Bytes
        $portableFiles += $res.Files
    }
    $portableBreakdown += [ordered]@{
        id = "custom-binaries"
        files = $portableFiles
        rawMB = [math]::Round($portableBytes / 1MB, 2)
    }

    $projExcludes = @($VaultSpec.portableAssets.globalProjectExcludes)
    if ($VaultSpec.portableAssets.extraDirectories) {
        foreach ($ed in $VaultSpec.portableAssets.extraDirectories) {
            $edSrc = Resolve-SpecPath $ed.source
            $edDest = Join-Path $StagePortableDir $ed.archiveRel
            $res = Copy-Or-MeasureFilteredTree -SourceDir $edSrc -DestDir $edDest -Excludes $projExcludes -MaxSingleFileMB 100 -CopyFiles $DoCopy
            $portableBytes += $res.Bytes
            $portableFiles += $res.Files
            $portableBreakdown += [ordered]@{
                id = $ed.name
                files = $res.Files
                rawMB = [math]::Round($res.Bytes / 1MB, 2)
                skippedLarge = $res.SkippedLarge
            }
        }
    }
    foreach ($proj in $VaultSpec.portableAssets.localProjects) {
        $projSrc = Resolve-SpecPath $proj.source
        $projDest = Join-Path $StagePortableDir $proj.archiveRel
        $res = Copy-Or-MeasureFilteredTree -SourceDir $projSrc -DestDir $projDest -Excludes $projExcludes -MaxSingleFileMB 80 -CopyFiles $DoCopy
        $portableBytes += $res.Bytes
        $portableFiles += $res.Files
        $portableBreakdown += [ordered]@{
            id = $proj.name
            files = $res.Files
            rawMB = [math]::Round($res.Bytes / 1MB, 2)
            skippedLarge = $res.SkippedLarge
        }
    }

    $preview = [ordered]@{
        generatedAt = (Get-Date).ToString("o")
        dryRun = [bool]$DryRun
        secretsVaultFiles = $secretsFiles
        secretsVaultRawMB = [math]::Round($secretsBytes / 1MB, 2)
        portableAssetsFiles = $portableFiles
        portableAssetsRawMB = [math]::Round($portableBytes / 1MB, 2)
        dpapiOscryptTargets = $dpapiTargets
        skippedLockedFiles = $allLockedPaths
        secretsBreakdown = $secretsBreakdown
        portableBreakdown = $portableBreakdown
    }

    if ($RefreshManifests -and (-not $DryRun)) {
        $extManifestPath = Join-Path $RepoRoot "manifests\ide-extensions.json"
        if (Test-Path -LiteralPath $extManifestPath) {
            $extJson = Get-Content -LiteralPath $extManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
            if (Get-Command code -ErrorAction SilentlyContinue) {
                $liveVscode = @(& code --list-extensions 2>$null | Where-Object { $_ } | Sort-Object -Unique)
                if ($liveVscode.Count -gt 0) { $extJson.vscode = $liveVscode }
            }
            [IO.File]::WriteAllText($extManifestPath, ($extJson | ConvertTo-Json -Depth 5), $Utf8NoBom)
        }
    }
    $previewPath = Join-Path $OutDir "vault-manifest.preview.json"
    [IO.File]::WriteAllText($previewPath, ($preview | ConvertTo-Json -Depth 6), $Utf8NoBom)

    if ($DoCopy) {
        $CryptoCli = Join-Path $RepoRoot "scripts\vault-crypto.mjs"
        $SecretsEnc = Join-Path $OutDir $VaultSpec.secretsVault.archiveName
        $PortableEnc = Join-Path $OutDir $VaultSpec.portableAssets.archiveName

        Write-Host "=== PC Ecosystem Vault Encryption (Isolated TTY) ===" -ForegroundColor Cyan
        $plainPass = $null
        while (-not $plainPass) {
            $p1 = Read-Host -Prompt "Nhap mat khau khoa Vault (toi thieu 12 ky tu, an)" -AsSecureString
            $p2 = Read-Host -Prompt "Nhap lai mat khau xac nhan" -AsSecureString
            $b1 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($p1)
            $b2 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($p2)
            try {
                $s1 = [Runtime.InteropServices.Marshal]::PtrToStringUni($b1)
                $s2 = [Runtime.InteropServices.Marshal]::PtrToStringUni($b2)
                if ($s1.Length -lt 12) {
                    Write-Host "[!] Mat khau phai tu 12 ky tu tro len. Vui long nhap lai." -ForegroundColor Yellow
                } elseif ($s1 -cne $s2) {
                    Write-Host "[!] Hai lan nhap khong khop. Vui long nhap lai." -ForegroundColor Yellow
                } else {
                    $plainPass = $s1
                }
            } finally {
                [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b1)
                [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b2)
            }
        }

        try {
            Write-Host "[1/2] Dang nen & ma hoa $($VaultSpec.secretsVault.archiveName)..." -ForegroundColor Cyan
            $encSecExit = Invoke-VaultCryptoWithPassphrase -CryptoCliPath $CryptoCli -CliArgs @("encrypt", "--in", $StageSecretsDir, "--out", $SecretsEnc, "--passphrase-stdin") -Passphrase $plainPass
            if ($encSecExit -ne 0) { throw "Failed to encrypt secrets-vault (exit $encSecExit)" }

            Write-Host "[1/2] Dang tu kiem chung giai ma $($VaultSpec.secretsVault.archiveName)..." -ForegroundColor DarkCyan
            $vSec = Invoke-VaultCryptoWithPassphrase -CryptoCliPath $CryptoCli -CliArgs @("verify", "--in", $SecretsEnc, "--passphrase-stdin") -Passphrase $plainPass
            if ($vSec -ne 0) { throw "Post-encrypt self-verify FAILED for secrets-vault (exit $vSec)" }

            Write-Host "[2/2] Dang nen & ma hoa $($VaultSpec.portableAssets.archiveName) (co the mat ~15-30s)..." -ForegroundColor Cyan
            $encPortExit = Invoke-VaultCryptoWithPassphrase -CryptoCliPath $CryptoCli -CliArgs @("encrypt", "--in", $StagePortableDir, "--out", $PortableEnc, "--passphrase-stdin") -Passphrase $plainPass
            if ($encPortExit -ne 0) { throw "Failed to encrypt portable-assets (exit $encPortExit)" }

            Write-Host "[2/2] Dang tu kiem chung giai ma $($VaultSpec.portableAssets.archiveName)..." -ForegroundColor DarkCyan
            $vPort = Invoke-VaultCryptoWithPassphrase -CryptoCliPath $CryptoCli -CliArgs @("verify", "--in", $PortableEnc, "--passphrase-stdin") -Passphrase $plainPass
            if ($vPort -ne 0) { throw "Post-encrypt self-verify FAILED for portable-assets (exit $vPort)" }
        } finally {
            $plainPass = $null
        }

        $shaSecrets = (Get-FileHash -LiteralPath $SecretsEnc -Algorithm SHA256).Hash.ToLowerInvariant()
        $shaPortable = (Get-FileHash -LiteralPath $PortableEnc -Algorithm SHA256).Hash.ToLowerInvariant()
        $manifestSha = [ordered]@{
            createdAt = (Get-Date).ToString("o")
            archives = @(
                [ordered]@{ name = $VaultSpec.secretsVault.archiveName; sha256 = $shaSecrets; sizeBytes = (Get-Item -LiteralPath $SecretsEnc).Length },
                [ordered]@{ name = $VaultSpec.portableAssets.archiveName; sha256 = $shaPortable; sizeBytes = (Get-Item -LiteralPath $PortableEnc).Length }
            )
        }
        [IO.File]::WriteAllText((Join-Path $OutDir "vault-manifest.sha256.json"), ($manifestSha | ConvertTo-Json -Depth 5), $Utf8NoBom)
    }

    Write-Output ($preview | ConvertTo-Json -Depth 5)
} finally {
    if (Test-Path -LiteralPath $StageSecretsDir) {
        Get-ChildItem -LiteralPath $StageSecretsDir -Recurse -File -Force -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -like "*portable-oscrypt-key.bin" } |
            ForEach-Object {
                try {
                    $zeroLen = [Math]::Max(32, [int]$_.Length)
                    [IO.File]::WriteAllBytes($_.FullName, (New-Object byte[] $zeroLen))
                } catch {}
            }
        Remove-Item -LiteralPath $StageSecretsDir -Recurse -Force -ErrorAction SilentlyContinue
    }
    if (Test-Path -LiteralPath $StagePortableDir) { Remove-Item -LiteralPath $StagePortableDir -Recurse -Force -ErrorAction SilentlyContinue }
    if ($DryRun -and $AutoCreatedOutDir -and (Test-Path -LiteralPath $OutDir)) {
        Remove-Item -LiteralPath $OutDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}
