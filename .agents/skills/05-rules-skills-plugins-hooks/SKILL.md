---
name: 05-rules-skills-plugins-hooks
description: Clone Thanhh2615/agent-skills and distribute global AI rules (GEMINI.md, AGENTS.md, RULES.md, SOUL.md), 95+ shared skills, NTFS junctions, OMP/Pi/Codex worker configs, and lifecycle hooks. Use as Phase 05 of PC bootstrap.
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

2. **Phân phối Hệ thống Global Rules (`GEMINI.md`, `AGENTS.md`, `RULES.md`, `SOUL.md`) có sao lưu `.bak`:**
   ```powershell
   function Copy-SafeRule([string]$Src, [string]$Dest) {
       if (-not (Test-Path $Src)) { return }
       $parent = Split-Path -Parent $Dest
       New-Item -ItemType Directory -Path $parent -Force | Out-Null
       if (Test-Path $Dest) { Copy-Item $Dest "$Dest.bak" -Force }
       if ((Get-Item $Src).PSIsContainer) {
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
   Copy-SafeRule "$r\ai-ecosystem-roo" "$($prof.userHome)\.roo\rules"
   ```

   *Lưu ý quan trọng:* Sau khi copy các file Rules, chạy lệnh thay thế đường dẫn user mặc định sang `$prof.userHome` và `$prof.dataRoot` nếu máy đích có tên user hoặc ổ đĩa khác máy gốc.

3. **Hợp nhất 12 Nhóm Chuyên môn trong `agent-skills/Skills/` vào `~/.agents/skills` & `~/.gemini/config/skills`:**
   ```powershell
   $sharedSkills = "$($prof.userHome)\.agents\skills"
   $agySkills = "$($prof.userHome)\.gemini\config\skills"
   New-Item -ItemType Directory -Path $sharedSkills, $agySkills -Force | Out-Null

   Get-ChildItem "$skillsRepo\Skills" -Directory | ForEach-Object {
       Get-ChildItem $_.FullName -Directory | Where-Object { Test-Path (Join-Path $_.FullName "SKILL.md") } | ForEach-Object {
           Copy-Item $_.FullName (Join-Path $sharedSkills $_.Name) -Recurse -Force
           Copy-Item $_.FullName (Join-Path $agySkills $_.Name) -Recurse -Force
       }
   }

   # Tạo Junction cho các skills dùng chung sang Hermes & OMP
   New-Item -ItemType Directory -Path "$($prof.userHome)\.hermes\skills", "$($prof.userHome)\.omp\agent\skills" -Force | Out-Null
   foreach ($sharedName in @("agent-reach", "design-taste-frontend", "solo", "unslop")) {
       $srcSkill = Join-Path $sharedSkills $sharedName
       if (Test-Path $srcSkill) {
           foreach ($targetDir in @("$($prof.userHome)\.hermes\skills\$sharedName", "$($prof.userHome)\.omp\agent\skills\$sharedName")) {
               if (-not (Test-Path $targetDir)) { New-Item -ItemType Junction -Path $targetDir -Target $srcSkill | Out-Null }
           }
       }
   }
   ```

4. **Lắp đặt Cấu hình Pi Workers, Extension Đặt Tên Phiên Tiếng Việt, OMP Superpowers & Lifecycle Hooks:**
   ```powershell
   New-Item -ItemType Directory -Path "$($prof.userHome)\.pi\agent\extensions", "$($prof.userHome)\.gemini\config\hooks", "$($prof.userHome)\.codex" -Force | Out-Null

   Copy-Item "templates/agent-configs/pi-workers.json" "$($prof.userHome)\.pi\agent\workers.json" -Force
   Copy-Item "templates/agent-configs/pi-orca-session-naming.ts" "$($prof.userHome)\.pi\agent\extensions\orca-session-naming.ts" -Force
   Copy-Item "templates/hooks/cockpit_rehydrate_after_compact.py" "$($prof.userHome)\.gemini\config\hooks\cockpit_rehydrate_after_compact.py" -Force

   node scripts/render-templates.mjs --profile .local-state/machine-profile.json --src templates/hooks/antigravity-hooks.json.tmpl --dest "$($prof.userHome)\.gemini\config\hooks.json"
   node scripts/render-templates.mjs --profile .local-state/machine-profile.json --src templates/hooks/codex-hooks.json.tmpl --dest "$($prof.userHome)\.codex\hooks.json"

   # Cài đặt bộ Superpowers cho OMP / Antigravity nếu chưa có
   $spDest = "$($prof.userHome)\.gemini\config\plugins\superpowers"
   if (-not (Test-Path "$spDest\skills")) {
       & git clone https://github.com/obra/superpowers.git $spDest
   }
   ```

## Verification

```powershell
$prof = Get-Content ".local-state/machine-profile.json" -Raw | ConvertFrom-Json
foreach ($mustExist in @(
    "$($prof.userHome)\.gemini\GEMINI.md",
    "$($prof.userHome)\.codex\AGENTS.md",
    "$($prof.userHome)\.pi\agent\workers.json",
    "$($prof.userHome)\.pi\agent\extensions\orca-session-naming.ts",
    "$($prof.userHome)\.gemini\config\hooks.json"
)) {
    if (-not (Test-Path $mustExist)) { throw "Missing rule/hook file: $mustExist" }
}
$skillCount = (Get-ChildItem "$($prof.userHome)\.agents\skills" -Directory).Count
Write-Host "[OK] Shared skills restored: $skillCount folders"
```

## Checkpoint

```powershell
node scripts/state-tracker.mjs set 05 PASS "Rules, shared skills, junctions, Pi extensions, and lifecycle hooks configured"
```
