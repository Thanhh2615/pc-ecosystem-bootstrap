[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("Export", "Rewrap")]
    [string]$Action,
    [string]$LocalStatePath = "",
    [string]$PortableKeyOut = "",
    [string]$AppDataDir = "",
    [string]$PortableKeyName = ".portable-oscrypt-key.bin",
    [switch]$SkipIfMissing
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$DpapiPrefix = [System.Text.Encoding]::ASCII.GetBytes('DPAPI')

function Clear-ByteArray([byte[]]$Buffer) {
    if ($null -ne $Buffer -and $Buffer.Length -gt 0) {
        [Array]::Clear($Buffer, 0, $Buffer.Length)
    }
}

function Unprotect-LocalStateKey([string]$PathToLocalState) {
    if (-not (Test-Path -LiteralPath $PathToLocalState)) {
        throw "Chromium Local State not found: $PathToLocalState"
    }
    $lsObj = Get-Content -LiteralPath $PathToLocalState -Raw -Encoding UTF8 | ConvertFrom-Json
    if (-not $lsObj -or -not $lsObj.os_crypt -or -not $lsObj.os_crypt.encrypted_key) {
        throw "os_crypt.encrypted_key missing in Local State: $PathToLocalState"
    }

    $decoded = [Convert]::FromBase64String([string]$lsObj.os_crypt.encrypted_key)
    try {
        if ($decoded.Length -le 5) {
            throw "Invalid os_crypt.encrypted_key length ($($decoded.Length)) in $PathToLocalState"
        }
        $prefixStr = [System.Text.Encoding]::ASCII.GetString($decoded, 0, 5)
        if ($prefixStr -cne 'DPAPI') {
            throw "Unsupported OSCrypt prefix '$prefixStr' in $PathToLocalState (expected DPAPI)"
        }
        $cipherBlob = New-Object byte[] ($decoded.Length - 5)
        try {
            [Buffer]::BlockCopy($decoded, 5, $cipherBlob, 0, $cipherBlob.Length)
            $masterKey = [System.Security.Cryptography.ProtectedData]::Unprotect(
                $cipherBlob,
                $null,
                [System.Security.Cryptography.DataProtectionScope]::CurrentUser
            )
            if ($null -eq $masterKey -or $masterKey.Length -ne 32) {
                $len = if ($null -eq $masterKey) { 0 } else { $masterKey.Length }
                Clear-ByteArray $masterKey
                throw "Expected 32-byte OSCrypt master key, got $len bytes"
            }
            return $masterKey
        } finally {
            Clear-ByteArray $cipherBlob
        }
    } finally {
        Clear-ByteArray $decoded
    }
}

if ($Action -eq "Export") {
    if (-not $LocalStatePath) { throw "-LocalStatePath is required for -Action Export" }
    if (-not $PortableKeyOut) { throw "-PortableKeyOut is required for -Action Export" }

    $masterKey = $null
    try {
        $masterKey = Unprotect-LocalStateKey -PathToLocalState $LocalStatePath
        $parentDir = Split-Path -Parent $PortableKeyOut
        if ($parentDir -and (-not (Test-Path -LiteralPath $parentDir))) {
            New-Item -ItemType Directory -Path $parentDir -Force | Out-Null
        }
        [IO.File]::WriteAllBytes($PortableKeyOut, $masterKey)
        Write-Output "[dpapi-oscrypt] Exported 32-byte portable OSCrypt key."
    } finally {
        Clear-ByteArray $masterKey
    }
    exit 0
}

if ($Action -eq "Rewrap") {
    if (-not $AppDataDir) { throw "-AppDataDir is required for -Action Rewrap" }
    $keyPath = Join-Path $AppDataDir $PortableKeyName
    $lsPath = Join-Path $AppDataDir "Local State"

    if (-not (Test-Path -LiteralPath $keyPath)) {
        if ($SkipIfMissing) {
            Write-Output "[dpapi-oscrypt] No portable key at $keyPath; skipping rewrap."
            exit 0
        }
        throw "Portable OSCrypt key missing: $keyPath"
    }

    $masterKey = $null
    $protectedBlob = $null
    $combined = $null
    $verifyKey = $null

    try {
        $masterKey = [IO.File]::ReadAllBytes($keyPath)
        if ($masterKey.Length -ne 32) {
            throw "Expected 32-byte portable OSCrypt key in $keyPath, got $($masterKey.Length)"
        }

        $protectedBlob = [System.Security.Cryptography.ProtectedData]::Protect(
            $masterKey,
            $null,
            [System.Security.Cryptography.DataProtectionScope]::CurrentUser
        )
        $combined = New-Object byte[] ($DpapiPrefix.Length + $protectedBlob.Length)
        [Buffer]::BlockCopy($DpapiPrefix, 0, $combined, 0, $DpapiPrefix.Length)
        [Buffer]::BlockCopy($protectedBlob, 0, $combined, $DpapiPrefix.Length, $protectedBlob.Length)
        $newB64 = [Convert]::ToBase64String($combined)

        if (Test-Path -LiteralPath $lsPath) {
            $lsObj = Get-Content -LiteralPath $lsPath -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($null -eq $lsObj) { $lsObj = [PSCustomObject]@{} }
        } else {
            $lsObj = [PSCustomObject]@{}
        }

        if ($null -eq $lsObj.os_crypt) {
            $lsObj | Add-Member -NotePropertyName "os_crypt" -NotePropertyValue ([PSCustomObject]@{ encrypted_key = $newB64 }) -Force
        } else {
            $lsObj.os_crypt | Add-Member -NotePropertyName "encrypted_key" -NotePropertyValue $newB64 -Force
        }

        $lsParent = Split-Path -Parent $lsPath
        if ($lsParent -and (-not (Test-Path -LiteralPath $lsParent))) {
            New-Item -ItemType Directory -Path $lsParent -Force | Out-Null
        }
        $jsonOut = $lsObj | ConvertTo-Json -Depth 16 -Compress
        [IO.File]::WriteAllText($lsPath, $jsonOut, $Utf8NoBom)

        $verifyKey = Unprotect-LocalStateKey -PathToLocalState $lsPath
        $matched = ($verifyKey.Length -eq 32)
        if ($matched) {
            for ($i = 0; $i -lt 32; $i++) {
                if ($verifyKey[$i] -ne $masterKey[$i]) {
                    $matched = $false
                    break
                }
            }
        }
        if (-not $matched) {
            throw "DPAPI rewrap self-verification failed for $lsPath; portable key preserved for retry."
        }

        $zeroBytes = New-Object byte[] 32
        [IO.File]::WriteAllBytes($keyPath, $zeroBytes)
        Remove-Item -LiteralPath $keyPath -Force
        Write-Output "[dpapi-oscrypt] Rewrapped Local State for current Windows user and wiped portable key."
    } finally {
        Clear-ByteArray $masterKey
        Clear-ByteArray $protectedBlob
        Clear-ByteArray $combined
        Clear-ByteArray $verifyKey
    }
    exit 0
}
