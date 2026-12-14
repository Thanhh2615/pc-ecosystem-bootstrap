[CmdletBinding()]
param(
    [switch]$ReadOnly,
    [switch]$Json,
    [string]$ProfilePath = "",
    [string]$DataRoot = "D:"
)

$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$UserHome = $env:USERPROFILE.TrimEnd('\', '/')
$LocalAppData = $env:LOCALAPPDATA.TrimEnd('\', '/')
$AppDataRoaming = $env:APPDATA.TrimEnd('\', '/')
$CleanDataRoot = $DataRoot.TrimEnd('\', '/')

if ($ProfilePath -and (Test-Path -LiteralPath $ProfilePath)) {
    $prof = Get-Content -LiteralPath $ProfilePath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($prof.userHome) { $UserHome = $prof.userHome.TrimEnd('\', '/') }
    if ($prof.localAppData) { $LocalAppData = $prof.localAppData.TrimEnd('\', '/') }
    if ($prof.roamingAppData) { $AppDataRoaming = $prof.roamingAppData.TrimEnd('\', '/') }
    if ($prof.dataRoot) { $CleanDataRoot = $prof.dataRoot.TrimEnd('\', '/') }
}

function Test-CommandPresent([string]$CmdName) {
    $cmd = Get-Command $CmdName -ErrorAction SilentlyContinue
    if ($cmd) { return [ordered]@{ name = $CmdName; status = "PASS"; path = $cmd.Source } }
    return [ordered]@{ name = $CmdName; status = "WARN"; path = $null }
}

function Test-PathPresent([string]$Label, [string]$TargetPath, [bool]$RequireReparse = $false) {
    if (Test-Path -LiteralPath $TargetPath) {
        $item = Get-Item -LiteralPath $TargetPath -Force -ErrorAction SilentlyContinue
        $isLink = [bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)
        if ($RequireReparse -and (-not $isLink)) {
            return [ordered]@{ name = $Label; status = "WARN"; note = "Exists as regular directory (not NTFS junction)" }
        }
        return [ordered]@{ name = $Label; status = "PASS"; isJunction = $isLink }
    }
    return [ordered]@{ name = $Label; status = "WARN"; note = "Missing" }
}

function Test-NoLegacyCockpitJunction([string]$HomeDir) {
    $legacyPath = "$HomeDir\.antigravity_cockpit"
    $currentPath = "$HomeDir\.cockpit_tools"
    $legacyItem = Get-Item -LiteralPath $legacyPath -Force -ErrorAction SilentlyContinue
    $currentItem = Get-Item -LiteralPath $currentPath -Force -ErrorAction SilentlyContinue
    if ($currentItem -and (-not ($currentItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) -and $legacyItem -and ($legacyItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        return [ordered]@{ name = "cockpit-legacy-junction-absent"; status = "WARN"; note = "Legacy .antigravity_cockpit NTFS junction breaks MSI updates under EnforceRedirectionTrust" }
    }
    return [ordered]@{ name = "cockpit-legacy-junction-absent"; status = "PASS" }
}

function Test-LocalPort([string]$ServiceName, [int]$Port) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
        $ok = $iar.AsyncWaitHandle.WaitOne(150, $false)
        if ($ok -and $client.Connected) {
            return [ordered]@{ service = $ServiceName; port = $Port; status = "PASS" }
        }
    } catch {} finally {
        $client.Close()
    }
    return [ordered]@{ service = $ServiceName; port = $Port; status = "WARN" }
}

function Summarize-Layer([object[]]$Checks) {
    $passCount = @($Checks | Where-Object { $_.status -eq "PASS" }).Count
    $total = $Checks.Count
    $layerStatus = if ($passCount -eq $total) { "PASS" } elseif ($passCount -gt 0) { "WARN" } else { "FAIL" }
    return [ordered]@{
        status = $layerStatus
        passed = $passCount
        total = $total
        checks = $Checks
    }
}

$l1 = @("git", "node", "npm", "pnpm", "bun", "python", "uv", "go", "gopls", "pwsh", "dotnet") | ForEach-Object { Test-CommandPresent $_ }
$l2 = @("docker", "kubectl", "helm", "k9s", "gh", "glab", "rg", "grep", "jq", "fd", "agy", "orca", "code") | ForEach-Object { Test-CommandPresent $_ }
$l3 = @("claude", "omp", "pi", "opencode", "mgy", "omo", "serena", "semgrep", "fcc-server", "pm2") | ForEach-Object { Test-CommandPresent $_ }
$l3 += ,(Test-PathPresent "hermes-home" "$CleanDataRoot\hermes\hermes-agent")
$l3 += ,(Test-PathPresent "codex-coder-shim" "$UserHome\.local\bin\codex-coder.ps1")

$l4 = @(
    (Test-PathPresent "antigravity-GEMINI.md" "$UserHome\.gemini\GEMINI.md"),
    (Test-PathPresent "codex-AGENTS.md" "$UserHome\.codex\AGENTS.md"),
    (Test-PathPresent "omp-RULES.md" "$UserHome\.omp\agent\RULES.md"),
    (Test-PathPresent "pi-AGENTS.md" "$UserHome\.pi\agent\AGENTS.md"),
    (Test-PathPresent "hermes-SOUL.md" "$UserHome\.hermes\SOUL.md"),
    (Test-PathPresent "shared-agents-skills" "$UserHome\.agents\skills"),
    (Test-PathPresent "junction-hermes" "$LocalAppData\hermes" $true),
    (Test-NoLegacyCockpitJunction $UserHome),
    (Test-PathPresent "junction-pg0" "$UserHome\.pg0" $true)
)

$l5 = @(
    (Test-PathPresent "agent-skills-mcps" "$CleanDataRoot\electron-project\agent-skills\MCPs"),
    (Test-PathPresent "mcp-craft-anything" "$UserHome\.agents\tools\craft"),
    (Test-PathPresent "mcp-rea" "$UserHome\.agents\tools\rea"),
    (Test-CommandPresent "serena")
)

$l6 = @(
    (Test-PathPresent "cockpit-tools-state" "$UserHome\.cockpit_tools"),
    (Test-PathPresent "cockpit-accounts-index" "$UserHome\.cockpit_tools\accounts.json"),
    (Test-PathPresent "cockpit-codex-index" "$UserHome\.cockpit_tools\codex_accounts.json"),
    (Test-PathPresent "omniroute-state" "$UserHome\.omniroute"),
    (Test-PathPresent "omniroute-sqlite" "$UserHome\.omniroute\storage.sqlite"),
    (Test-PathPresent "9router-state" "$AppDataRoaming\9router"),
    (Test-PathPresent "anca-state" "$AppDataRoaming\anca\database.sqlite"),
    (Test-PathPresent "fcc-state" "$UserHome\.fcc"),
    (Test-PathPresent "unified2api-config" "$CleanDataRoot\electron-project\unified2api\data\config.json"),
    (Test-PathPresent "local-proj-utilix" "$CleanDataRoot\electron-project\utilix"),
    (Test-PathPresent "local-proj-metagraph" "$CleanDataRoot\electron-project\metagraph"),
    (Test-PathPresent "local-proj-anca-cockpit" "$CleanDataRoot\orca-custom-extensions\anca-cockpit")
)

$l7 = @(
    (Test-LocalPort "omniroute-local" 20130),
    (Test-LocalPort "9router" 20128),
    (Test-LocalPort "opencode2api-local" 8080),
    (Test-LocalPort "unified2api-webui" 8081),
    (Test-LocalPort "zen-proxy" 8787),
    (Test-LocalPort "zcode2api-local" 3101),
    (Test-LocalPort "kiloproxy-local" 5380),
    (Test-LocalPort "hindsight-local" 8888)
)

$report = [ordered]@{
    timestamp = (Get-Date).ToString("o")
    readOnly = [bool]$ReadOnly
    dataRoot = $CleanDataRoot
    layers = [ordered]@{
        layer1 = Summarize-Layer $l1
        layer2 = Summarize-Layer $l2
        layer3 = Summarize-Layer $l3
        layer4 = Summarize-Layer $l4
        layer5 = Summarize-Layer $l5
        layer6 = Summarize-Layer $l6
        layer7 = Summarize-Layer $l7
    }
}

if ($Json) {
    Write-Output ($report | ConvertTo-Json -Depth 6)
} else {
    Write-Host "=== PC Ecosystem 7-Layer Doctor Report ($($report.timestamp)) ==="
    foreach ($prop in $report.layers.Keys) {
        $ly = $report.layers[$prop]
        Write-Host ("  [{0}] {1}: {2}/{3} checks PASS" -f $ly.status, $prop, $ly.passed, $ly.total)
    }
}
$hasFail = $false
foreach ($k in $report.layers.Keys) {
    if ($report.layers[$k].status -eq "FAIL") { $hasFail = $true }
}
if ((-not $ReadOnly) -and $hasFail) { exit 1 }
exit 0
