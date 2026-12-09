---
name: 04-ai-harnesses-and-clis
description: Install all AI coding harnesses, global CLIs, Hermes Agent (+ NTFS junction), MCP stdio engines (Serena, Craft-Anything, REA), CodeQL, role shims, and User PATH entries. Use as Phase 04 of PC bootstrap.
---

# 04 — AI Coding Harnesses, Global CLIs & Role Wrappers

## Preconditions

- Pha `02` (`Node`, `Bun`, `Python`, `uv`, `Git`) đã đạt `PASS`.
- Đọc cấu hình từ `.local-state/machine-profile.json`, [manifests/global-packages.json](../../../manifests/global-packages.json), [manifests/git-repositories.json](../../../manifests/git-repositories.json) và [manifests/path-and-junctions.json](../../../manifests/path-and-junctions.json).

## Procedure

1. **Cài đặt Global Packages qua `npm`, `bun`, `uv tool` và `pip`:**
   ```powershell
   $globals = Get-Content "manifests/global-packages.json" -Raw -Encoding UTF8 | ConvertFrom-Json

   # 1. NPM Globals (pnpm, yarn, pm2, pi, opencode, omniroute, 9router, dsh, dsh-tui, command-code)
   & npm install -g @($globals.npm)

   # 2. Bun Globals (OMP: @oh-my-pi/pi-coding-agent + native bindings)
   & bun add -g @($globals.bun)

   # 3. UV Tools (serena-agent, graphifyy, agent-reach, semgrep)
   foreach ($tool in $globals.uvTools) {
       & uv tool install $tool --force
   }

   # 3b. Go Tools (gopls cho Serena LSP)
   if (Get-Command go -ErrorAction SilentlyContinue) {
       foreach ($goPkg in @($globals.go)) {
           if ($goPkg) { & go install $goPkg }
       }
   }

   # 4. Python CLI Packages (headroom-ai, kilo-proxy, frida, frida-tools, ast-grep-cli, mcp)
   & python -m pip install --user --upgrade @($globals.pip)
   ```

2. **Cài đặt Claude Code Native CLI & CodeQL CLI:**
   ```powershell
   $prof = Get-Content ".local-state/machine-profile.json" -Raw -Encoding UTF8 | ConvertFrom-Json
   New-Item -ItemType Directory -Path "$($prof.userHome)\.local\bin" -Force | Out-Null

   if (-not (Test-Path "$($prof.userHome)\.local\bin\claude.exe")) {
       irm https://claude.ai/install.ps1 | iex
   }

   $codeqlDir = "$($prof.dataRoot)\tools\codeql"
   if (-not (Test-Path "$codeqlDir\codeql.exe") -and (Get-Command gh -ErrorAction SilentlyContinue)) {
       New-Item -ItemType Directory -Path "$($prof.dataRoot)\tools" -Force | Out-Null
       $tmpZip = Join-Path $env:TEMP "codeql-win64.zip"
       & gh release download --repo github/codeql-cli-binaries --pattern "codeql-win64.zip" --output $tmpZip --clobber
       if (Test-Path $tmpZip) {
           & 7z x $tmpZip "-o$($prof.dataRoot)\tools" -y
           Remove-Item $tmpZip -Force -ErrorAction SilentlyContinue
       }
   }
   ```

3. **Clone & Thiết lập Hermes Agent (`NousResearch/hermes-agent`) kèm NTFS Junction:**
   ```powershell
   $hermesRoot = "$($prof.dataRoot)\hermes"
   $hermesRepo = "$hermesRoot\hermes-agent"
   New-Item -ItemType Directory -Path $hermesRoot -Force | Out-Null
   if (-not (Test-Path "$hermesRepo\.git")) {
       & git clone https://github.com/NousResearch/hermes-agent.git $hermesRepo
   } else {
       & git -C $hermesRepo pull --ff-only
   }

   # Nối NTFS Junction từ %LOCALAPPDATA%\hermes -> {{DATA_ROOT}}\hermes
   $hermesLink = "$($prof.localAppData)\hermes"
   if (-not (Test-Path $hermesLink)) {
       New-Item -ItemType Junction -Path $hermesLink -Target $hermesRoot | Out-Null
   }
   ```

4. **Clone Local Stdio MCP Engines (`craft-anything` & `rea`):**
   ```powershell
   $toolsRoot = "$($prof.userHome)\.agents\tools"
   New-Item -ItemType Directory -Path $toolsRoot -Force | Out-Null
   if (-not (Test-Path "$toolsRoot\craft\.git")) {
       & git clone https://github.com/storytold/craft-anything.git "$toolsRoot\craft"
   }
   if (-not (Test-Path "$toolsRoot\rea\.git")) {
       & git clone https://github.com/morluto/rea.git "$toolsRoot\rea"
   }
   ```

5. **Render Role Wrappers (`*-coder.ps1` + `.cmd` shims) vào `~/.local/bin` & Cập nhật User `PATH`:**
   ```powershell
   node scripts/render-templates.mjs --profile .local-state/machine-profile.json --src templates/wrappers --dest "$($prof.userHome)\.local\bin"

   # Tạo cặp .cmd mỏng gọi tương ứng từng file .ps1 để mọi shell (cmd/PowerShell/Orca) đều gọi được
   Get-ChildItem "$($prof.userHome)\.local\bin\*-coder.ps1", "$($prof.userHome)\.local\bin\claude-zen.ps1" | ForEach-Object {
       $cmdFile = [IO.Path]::ChangeExtension($_.FullName, ".cmd")
       $cmdBody = "@echo off`r`npowershell -NoProfile -ExecutionPolicy Bypass -File `"%~dp0$($_.Name)`" %*`r`n"
       [IO.File]::WriteAllText($cmdFile, $cmdBody, (New-Object System.Text.UTF8Encoding($false)))
   }

   # Bổ sung đầy đủ đường dẫn chuẩn từ manifests/path-and-junctions.json vào User PATH (không trùng lặp)
   $layout = Get-Content "manifests/path-and-junctions.json" -Raw -Encoding UTF8 | ConvertFrom-Json
   $curUserPath = ([Environment]::GetEnvironmentVariable("Path", "User") -split ";") | Where-Object { $_ }
   foreach ($rawEntry in $layout.userPathEntries) {
       $resolved = $rawEntry.Replace("{{USER_HOME}}", $prof.userHome).Replace("{{LOCALAPPDATA}}", $prof.localAppData).Replace("{{APPDATA}}", $prof.roamingAppData).Replace("{{DATA_ROOT}}", $prof.dataRoot)
       if ($curUserPath -notcontains $resolved) { $curUserPath += $resolved }
   }
   [Environment]::SetEnvironmentVariable("Path", ($curUserPath -join ";"), "User")
   $env:Path = ([Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + ($curUserPath -join ";"))
   ```

## Verification

Xác minh các binary điều phối AI và wrappers đã sẵn sàng thực thi:
```powershell
foreach ($cmd in @("omp", "pi", "opencode", "omniroute", "pm2", "serena", "semgrep", "gopls", "grep")) {
    $c = Get-Command $cmd -ErrorAction SilentlyContinue
    if (-not $c) { throw "Missing AI CLI after Phase 04: $cmd" }
    Write-Host "[OK] $cmd -> $($c.Source)"
}
if (-not (Test-Path "$env:USERPROFILE\.local\bin\pi-coder.cmd")) { throw "Missing role wrapper shims in ~/.local/bin" }
```

## Checkpoint

```powershell
node scripts/state-tracker.mjs set 04 PASS "AI harnesses, OMP, Pi, Hermes junction, UV tools, and role shims installed"
```
