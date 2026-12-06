---
name: 03-desktop-apps-and-ides
description: Install Docker, Kubernetes tools (kubectl, helm, k9s, Lens, minikube, kind, lazydocker), database/API clients, CLI powertools, IDEs, AI desktop apps, security/mobile tools, Windows UX apps, and IDE extensions. Use as Phase 03 of PC bootstrap.
---

# 03 — Desktop Apps, Containers/K8s, Security & IDE Extensions

## Preconditions

- Pha `02` (`02-core-runtimes-toolchains`) đã đạt `PASS`.
- Đọc cấu hình `installProfile` từ `.local-state/machine-profile.json` và danh sách từ [manifests/winget-packages.json](../../../manifests/winget-packages.json), [manifests/ide-extensions.json](../../../manifests/ide-extensions.json), [manifests/manual-installers.json](../../../manifests/manual-installers.json).

## Procedure

1. **Lọc danh sách ứng dụng theo `installProfile` đã chọn ở Pha `01`:**
   - Nếu `installProfile == "essential"`: cài các gói có `tier == "essential"`.
   - Nếu `installProfile == "full"`: cài các gói có `tier` thuộc `@("essential", "full")` (bao gồm trọn bộ Docker, Kubernetes `kubectl`/`helm`/`k9s`/`Lens`/`minikube`/`kind`/`lazydocker`, `gcloud`, `cloudflared`, `DataGrip`, `DBeaver`, `Bruno`, `RedisInsight`, `MongoDB Compass`, `mongosh`, `sqlite3`, `psql`, `rg`, `lazygit`, `delta`, `fzf`, `zoxide`, `bat`, `eza`, `oh-my-posh`, `JetBrainsMono Nerd Font`, `Antigravity`, `Orca`, `VS Code`, `WebStorm`, `Android Studio`, `OpenCode`, `Claude`, `ChatGPT`, `Gemini`, `Ollama`, `adb`/`PlatformTools`, `ILSpy`, `Wireshark`, `Nmap`, `Reqable`, `Sysinternals`, `PowerToys`, `Everything`, `ShareX`, `Bitwarden`, `Obsidian`, `Tailscale`, `WARP`, `ProtonVPN`, `Lark`, `Linear`...).
   - Nếu `installProfile == "custom"`: cài thêm nhóm `optional` (Terraform, AWSCLI, AzureCLI, Cursor, Cutter, jadx, Ghidra, BurpSuite, Postman...) hoặc danh sách nhóm do người dùng chỉ định.

2. **Chạy vòng lặp cài đặt chịu lỗi (Fault-Tolerant Batch Installer):**
   ```powershell
   $prof = Get-Content ".local-state/machine-profile.json" -Raw -Encoding UTF8 | ConvertFrom-Json
   $manifest = Get-Content "manifests/winget-packages.json" -Raw -Encoding UTF8 | ConvertFrom-Json
   $allowedTiers = switch ($prof.installProfile) {
       "essential" { @("essential") }
       "custom" { @("essential", "full", "optional") }
       default { @("essential", "full") }
   }
   $targets = $manifest.packages | Where-Object { $_.group -ne "core" -and ($allowedTiers -contains $_.tier) }
   $failedApps = @()

   foreach ($pkg in $targets) {
       Write-Host "=== Installing [$($pkg.group)] $($pkg.id) ==="
       & winget install --id $pkg.id -e --accept-source-agreements --accept-package-agreements --disable-interactivity
       if ($LASTEXITCODE -ne 0) {
           & winget list --id $pkg.id -e | Out-Null
           if ($LASTEXITCODE -ne 0) { $failedApps += $pkg.id }
       }
   }
   if ($failedApps.Count -gt 0) {
       Write-Warning "Winget packages to retry or check manually: $($failedApps -join ', ')"
       node scripts/state-tracker.mjs set 03 WARN ("Failed winget IDs: " + ($failedApps -join ","))
   }
   ```

3. **Làm mới `PATH` và cài đặt toàn bộ Extensions cho VS Code & Antigravity IDE:**
   ```powershell
   $env:Path = ([Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User"))
   $exts = Get-Content "manifests/ide-extensions.json" -Raw -Encoding UTF8 | ConvertFrom-Json

   if (Get-Command code -ErrorAction SilentlyContinue) {
       foreach ($ext in $exts.vscode) { & code --install-extension $ext --force }
   }
   $agyIdeCli = "$env:LOCALAPPDATA\Programs\Antigravity IDE\bin\antigravity-ide.cmd"
   if (-not (Test-Path $agyIdeCli)) { $agyIdeCli = (Get-Command antigravity-ide -ErrorAction SilentlyContinue).Source }
   if ($agyIdeCli -and (Test-Path $agyIdeCli)) {
       foreach ($ext in $exts.antigravityIde) { & $agyIdeCli --install-extension $ext --force }
   }
   ```

4. **Tổng hợp danh sách ứng dụng cài rời ngoài Winget (`manifests/manual-installers.json`):**
   Đọc `manifests/manual-installers.json` và lưu ghi chú ngắn gọn các bộ cài đặc thù (`Cockpit Tools`, `DeepSeek Harness Desktop`, `TRAE`, `T3 Code`, `MuMuPlayer`, `DeskIn`, `WPS Office`) để thông báo một lần ở báo cáo tổng kết cuối cùng.

## Verification

Kiểm tra các CLI quan trọng của tầng Containers/K8s, CLI Powertools và IDEs đã nằm trong `PATH`:
```powershell
$mustCheck = @("gh", "rg", "jq", "fd", "code")
if ($prof.installProfile -ne "essential") {
    $mustCheck += @("docker", "kubectl", "helm", "k9s", "adb")
}
foreach ($bin in $mustCheck) {
    $found = Get-Command $bin -ErrorAction SilentlyContinue
    Write-Host ("[{0}] {1}" -f $(if ($found) { "OK" } else { "WARN" }), $bin)
}
```

## Checkpoint

Ghi nhận hoàn tất Pha `03` (kèm ghi chú các gói cần reboot như Docker/WSL nếu có):
```powershell
node scripts/state-tracker.mjs set 03 PASS "Desktop apps, K8s/Cloud tools, and IDE extensions installed"
```
