[CmdletBinding()]
param(
    [switch]$DryRun,
    [switch]$StageAndEncrypt,
    [switch]$RefreshManifests,
    [string]$OutDir = "",
    [string]$DataRoot = "D:"
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$RepoRoot = Split-Path -Parent $PSScriptRoot
$VaultSpecPath = Join-Path $RepoRoot "manifests\vault-spec.json"
if (-not (Test-Path -LiteralPath $VaultSpecPath)) {
    throw "Vault specification missing: $VaultSpecPath"
}

$VaultSpec = Get-Content -LiteralPath $VaultSpecPath -Raw -Encoding UTF8 | ConvertFrom-Json
$CleanDataRoot = $DataRoot.TrimEnd('\', '/')
$UserHome = $env:USERPROFILE.TrimEnd('\', '/')
$AppDataRoaming = $env:APPDATA.TrimEnd('\', '/')
$LocalAppData = $env:LOCALAPPDATA.TrimEnd('\', '/')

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

function Copy-Or-MeasureFilteredTree {
    param(
        [string]$SourceDir,
        [string]$DestDir,
        [string[]]$Excludes,
        [int]$MaxSingleFileMB = 200,
        [bool]$CopyFiles = $false
    )
    $stats = @{ Files = 0; Bytes = 0L; SkippedLarge = 0 }
    if (-not (Test-Path -LiteralPath $SourceDir)) { return $stats }

    $item = Get-Item -LiteralPath $SourceDir -Force
    if (-not $item.PSIsContainer) {
        $sizeMB = $item.Length / 1MB
        if ($sizeMB -gt $MaxSingleFileMB) {
            $stats.SkippedLarge = 1
            return $stats
        }
        $stats.Files = 1
        $stats.Bytes = $item.Length
        if ($CopyFiles) {
            $parent = Split-Path -Parent $DestDir
            if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
            Copy-Item -LiteralPath $SourceDir -Destination $DestDir -Force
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
            $sub = Copy-Or-MeasureFilteredTree -SourceDir $childSrc -DestDir $childDest -Excludes $Excludes -MaxSingleFileMB $MaxSingleFileMB -CopyFiles $CopyFiles
            $stats.Files += $sub.Files
            $stats.Bytes += $sub.Bytes
            $stats.SkippedLarge += $sub.SkippedLarge
        } else {
            if (($entry.Length / 1MB) -gt $MaxSingleFileMB) {
                $stats.SkippedLarge += 1
                continue
            }
            $stats.Files += 1
            $stats.Bytes += $entry.Length
            if ($CopyFiles) {
                if (-not (Test-Path -LiteralPath $DestDir)) { New-Item -ItemType Directory -Path $DestDir -Force | Out-Null }
                Copy-Item -LiteralPath $childSrc -Destination $childDest -Force
            }
        }
    }
    return $stats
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

    foreach ($group in $VaultSpec.secretsVault.items) {
        $srcRoot = Resolve-SpecPath $group.source
        $groupBytes = 0L
        $groupFiles = 0
        $excludes = @()
        if ($group.exclude) { $excludes = @($group.exclude) }

        if (Test-Path -LiteralPath $srcRoot) {
            foreach ($inc in $group.include) {
                if ($inc -eq "*") {
                    $destTarget = Join-Path $StageSecretsDir $group.archiveRel
                    $res = Copy-Or-MeasureFilteredTree -SourceDir $srcRoot -DestDir $destTarget -Excludes $excludes -MaxSingleFileMB 50 -CopyFiles $DoCopy
                    $groupBytes += $res.Bytes
                    $groupFiles += $res.Files
                } else {
                    $subSrc = Join-Path $srcRoot $inc
                    $subDest = Join-Path (Join-Path $StageSecretsDir $group.archiveRel) $inc
                    $res = Copy-Or-MeasureFilteredTree -SourceDir $subSrc -DestDir $subDest -Excludes $excludes -MaxSingleFileMB 50 -CopyFiles $DoCopy
                    $groupBytes += $res.Bytes
                    $groupFiles += $res.Files
                }
            }
        }
        $secretsBytes += $groupBytes
        $secretsFiles += $groupFiles
        $secretsBreakdown += [ordered]@{
            id = $group.id
            files = $groupFiles
            rawMB = [math]::Round($groupBytes / 1MB, 2)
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
        secretsBreakdown = $secretsBreakdown
        portableBreakdown = $portableBreakdown
    }

    $Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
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

        Write-Host "[1/2] Dang nen & ma hoa $($VaultSpec.secretsVault.archiveName)..." -ForegroundColor Cyan
        $plainPass | & node $CryptoCli encrypt --in $StageSecretsDir --out $SecretsEnc --passphrase-stdin
        if ($LASTEXITCODE -ne 0) { $plainPass = $null; throw "Failed to encrypt secrets-vault" }

        Write-Host "[2/2] Dang nen & ma hoa $($VaultSpec.portableAssets.archiveName) (co the mat ~15-30s)..." -ForegroundColor Cyan
        $plainPass | & node $CryptoCli encrypt --in $StagePortableDir --out $PortableEnc --passphrase-stdin
        $encExit = $LASTEXITCODE
        $plainPass = $null
        if ($encExit -ne 0) { throw "Failed to encrypt portable-assets" }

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
    if (Test-Path -LiteralPath $StageSecretsDir) { Remove-Item -LiteralPath $StageSecretsDir -Recurse -Force -ErrorAction SilentlyContinue }
    if (Test-Path -LiteralPath $StagePortableDir) { Remove-Item -LiteralPath $StagePortableDir -Recurse -Force -ErrorAction SilentlyContinue }
    if ($DryRun -and $AutoCreatedOutDir -and (Test-Path -LiteralPath $OutDir)) {
        Remove-Item -LiteralPath $OutDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}
