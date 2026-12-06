---
name: 05-rules-skills-plugins-hooks
description: Clone Thanhh2615/agent-skills and distribute global AI rules (GEMINI.md, AGENTS.md, RULES.md, SOUL.md), 95+ shared skills, NTFS junctions, OMP research repos, Pi/Codex worker configs, and lifecycle hooks. Use as Phase 05 of PC bootstrap.
---

# 05 — Global Rules, Shared Skills, Plugins & Lifecycle Hooks

## Preconditions

- Pha `04` (`04-ai-harnesses-and-clis`) đã đạt `PASS`.
- Đọc cấu hình từ `.local-state/machine-profile.json`, [manifests/git-repositories.json](../../../manifests/git-repositories.json) và [templates/agent-configs](../../../templates/agent-configs).

## Procedure

1. **Clone / Cập nhật Kho Chuẩn `Thanhh2615/agent-skills`:**
   ```powershell
   $prof = Get-Content ".local-state/machine-profile.json" -Raw -Encoding UTF8 | ConvertFrom-Json
   $skillsRepo = "$($prof.dataRoot)\electron-project\agent-skills"
   New-Item -ItemType Directory -Path "$($prof.dataRoot)\electron-project" -Force | Out-Null
   if (-not (Test-Path "$skillsRepo\.git")) {
       & git clone https://github.com/Thanhh2615/agent-skills.git $skillsRepo
   } else {
       & git -C $skillsRepo pull --ff-only
   }
   ```

2. **Phân phối Hệ thống Global Rules cho toàn bộ AI Harnesses & Ánh xạ đường dẫn động:**
   ```powershell
   function Copy-SafeRule([string]$Src, [string]$Dest) {
       if (-not (Test-Path $Src)) { return }
       $parent = Split-Path -Parent $Dest
       New-Item -ItemType Directory -Path $parent -Force | Out-Null
       if (Test-Path $Dest) { Copy-Item $Dest "$Dest.bak" -Force }
       if ((Get-Item $Src).PSIsContainer) {
           New-Item -ItemType Directory -Path $Dest -Force | Out-Null
           Copy-Item "$Src\*" $Dest -Recurse -Force
       } else {
           Copy-Item $Src $Dest -Force
       }
   }

   $r = "$skillsRepo\Rules"
   Copy-SafeRule "$r\GEMINI.md" "$($prof.userHome)\.gemini\GEMINI.md"
   Copy-SafeRule "$r\AGENTS-codex.md" "$($prof.userHome)\.codex\AGENTS.md"
   Copy-SafeRule "$r\AGENTS-omp" "$($prof.userHome)\.omp\agent"
   Copy-SafeRule "$r\AGENTS-pi.md" "$($prof.userHome)\.pi\agent\AGENTS.md"
   Copy-SafeRule "$r\SOUL-hermes.md" "$($prof.userHome)\.hermes\SOUL.md"
   Copy-SafeRule "$r\AGENTS-opencode-omo" "$($prof.userHome)\.config\opencode"
   Copy-SafeRule "$r\AGENTS-opencode-omo" "$($prof.userHome)\.omo\agent"
   Copy-SafeRule "$r\ai-ecosystem-roo" "$($prof.userHome)\.roo\rules"
   Copy-SafeRule "$r\copilot-continue-orca" "$($prof.userHome)\.copilot"
   Copy-SafeRule "$r\copilot-continue-orca" "$($prof.userHome)\.continue"
   Copy-SafeRule "$r\copilot-continue-orca" "$($prof.userHome)\.orca"

   # Ánh xạ tự động đường dẫn mẫu bên trong các file Rules .md sang userHome & dataRoot thực tế
   $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
   $ruleFiles = @(
       "$($prof.userHome)\.gemini\GEMINI.md",
       "$($prof.userHome)\.codex\AGENTS.md",
       "$($prof.userHome)\.pi\agent\AGENTS.md",
       "$($prof.userHome)\.omp\agent\AGENTS.md",
       "$($prof.userHome)\.omp\agent\RULES.md"
   ) | Where-Object { Test-Path $_ }
   foreach ($rf in $ruleFiles) {
       $txt = Get-Content -LiteralPath $rf -Raw -Encoding UTF8
       $txt = $txt -replace 'C:/Users/[^/)\s`"]+', ($prof.userHome -replace '\\', '/')
       $txt = $txt -replace 'C:\\Users\\[^\\\s`"]+', $prof.userHome
       $txt = $txt -replace '\bD:\\', "$($prof.dataRoot)\"
       [IO.File]::WriteAllText($rf, $txt, $utf8NoBom)
   }
   ```

3. **Hợp nhất 12 Nhóm Chuyên môn trong `agent-skills/Skills/` & Tạo Junctions đa Harness:**
   ```powershell
   $sharedSkills = "$($prof.userHome)\.agents\skills"
   $agySkills = "$($prof.userHome)\.gemini\config\skills"
   New-Item -ItemType Directory -Path $sharedSkills, $agySkills, "$($prof.userHome)\.hermes\skills", "$($prof.userHome)\.omp\agent\skills" -Force | Out-Null

   Get-ChildItem "$skillsRepo\Skills" -Directory | ForEach-Object {
       Get-ChildItem $_.FullName -Directory | Where-Object { Test-Path (Join-Path $_.FullName "SKILL.md") } | ForEach-Object {
           $skillDest = Join-Path $sharedSkills $_.Name
           Copy-Item $_.FullName $skillDest -Recurse -Force
           Copy-Item $_.FullName (Join-Path $agySkills $_.Name) -Recurse -Force
           foreach ($hDir in @("$($prof.userHome)\.hermes\skills\$($_.Name)", "$($prof.userHome)\.omp\agent\skills\$($_.Name)")) {
               if (-not (Test-Path $hDir)) { New-Item -ItemType Junction -Path $hDir -Target $skillDest | Out-Null }
           }
       }
   }
   ```

4. **Clone 9 OMP Research Repos, Cài Superpowers & Áp dụng Pi/Codex Worker Profiles + Hooks:**
   ```powershell
   $repoManifest = Get-Content "manifests/git-repositories.json" -Raw -Encoding UTF8 | ConvertFrom-Json
   $ompResRoot = "$($prof.userHome)\.omp\research\repos"
   New-Item -ItemType Directory -Path $ompResRoot -Force | Out-Null
   foreach ($rr in $repoManifest.ompResearchRepos) {
       $dest = Join-Path $ompResRoot $rr.name
       if (-not (Test-Path "$dest\.git")) { & git clone --depth 1 $rr.url $dest }
   }

   $spDest = "$($prof.userHome)\.gemini\config\plugins\superpowers"
   if (-not (Test-Path "$spDest\skills")) { & git clone https://github.com/obra/superpowers.git $spDest }

   New-Item -ItemType Directory -Path "$($prof.userHome)\.pi\agent\extensions", "$($prof.userHome)\.gemini\config\hooks", "$($prof.userHome)\.codex" -Force | Out-Null
   Copy-Item "templates/agent-configs/pi-workers.json" "$($prof.userHome)\.pi\agent\workers.json" -Force
   Copy-Item "templates/agent-configs/pi-orca-session-naming.ts" "$($prof.userHome)\.pi\agent\extensions\orca-session-naming.ts" -Force
   Copy-Item "templates/hooks/cockpit_rehydrate_after_compact.py" "$($prof.userHome)\.gemini\config\hooks\cockpit_rehydrate_after_compact.py" -Force

   # Khởi tạo Codex worker profiles (tắt node_repl cho headless workers nếu chưa có bản từ Vault)
   $codexProfiles = Get-Content "templates/agent-configs/codex-worker-profiles.json" -Raw -Encoding UTF8 | ConvertFrom-Json
   foreach ($roleName in $codexProfiles.profiles.PSObject.Properties.Name) {
       $tomlPath = "$($prof.userHome)\.codex\$roleName.config.toml"
       if (-not (Test-Path $tomlPath)) {
           $tomlBody = "[mcp_servers.node_repl]`r`nenabled = false`r`n"
           [IO.File]::WriteAllText($tomlPath, $tomlBody, $utf8NoBom)
       }
   }

   node scripts/render-templates.mjs --profile .local-state/machine-profile.json --src templates/hooks/antigravity-hooks.json.tmpl --dest "$($prof.userHome)\.gemini\config\hooks.json"
   node scripts/render-templates.mjs --profile .local-state/machine-profile.json --src templates/hooks/codex-hooks.json.tmpl --dest "$($prof.userHome)\.codex\hooks.json"
   ```
   *(Lưu ý: 20 Marketplace Plugins của Antigravity liệt kê trong `agent-skills/Skills/Installed-Plugins-Manifest.md` được bật trực tiếp trong Plugins Manager của Antigravity App sau khi đăng nhập tài khoản Google).*

## Verification

```powershell
$prof = Get-Content ".local-state/machine-profile.json" -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($mustExist in @(
    "$($prof.userHome)\.gemini\GEMINI.md",
    "$($prof.userHome)\.codex\AGENTS.md",
    "$($prof.userHome)\.omo\agent",
    "$($prof.userHome)\.pi\agent\workers.json",
    "$($prof.userHome)\.codex\coder.config.toml",
    "$($prof.userHome)\.gemini\config\hooks.json"
)) {
    if (-not (Test-Path $mustExist)) { throw "Missing rule/hook/profile target: $mustExist" }
}
```

## Checkpoint

```powershell
node scripts/state-tracker.mjs set 05 PASS "Rules, 95+ skills, junctions, 9 OMP research repos, Codex/Pi profiles, and hooks configured"
```
