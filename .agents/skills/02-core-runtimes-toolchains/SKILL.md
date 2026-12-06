---
name: 02-core-runtimes-toolchains
description: Install core Windows runtimes, compilers, shells, and build toolchains (PowerShell 7, Git, Node 24, fnm, Python 3.14, uv, Bun, Go, Rust, CMake, Ninja, 7zip, VS C++ Build Tools, .NET 10, WSL2). Use as Phase 02 of PC bootstrap.
---

# 02 — Core Runtimes & Build Toolchains

## Preconditions

- File `.local-state/machine-profile.json` đã được tạo từ [01-preflight-and-machine-map](../01-preflight-and-machine-map/SKILL.md).
- Danh mục gói cốt lõi đọc từ [manifests/winget-packages.json](../../../manifests/winget-packages.json) (`group == "core"`).

## Procedure

1. **Cài đặt tuần tự toàn bộ nhóm `core` qua `winget` (Idempotent):**
   Chạy script PowerShell sau để cài mọi gói thuộc nhóm `core` (tự truyền `--override` cho Visual Studio C++ Build Tools để đủ trình biên dịch C++ & Windows SDK cho native modules như `better-sqlite3` / `electron-gyp`):
   ```powershell
   $manifest = Get-Content "manifests/winget-packages.json" -Raw -Encoding UTF8 | ConvertFrom-Json
   $corePkgs = $manifest.packages | Where-Object { $_.group -eq "core" }
   $failed = @()
   foreach ($pkg in $corePkgs) {
       Write-Host "=== Installing Core Package: $($pkg.id) ($($pkg.name)) ==="
       $wingetArgs = @("install", "--id", $pkg.id, "-e", "--accept-source-agreements", "--accept-package-agreements", "--disable-interactivity")
       if ($pkg.override) { $wingetArgs += @("--override", $pkg.override) }
       & winget @wingetArgs
       if ($LASTEXITCODE -ne 0) {
           # Kiểm tra xem gói thực ra đã cài sẵn chưa trước khi đánh dấu lỗi
           & winget list --id $pkg.id -e | Out-Null
           if ($LASTEXITCODE -ne 0) { $failed += $pkg.id }
       }
   }
   if ($failed.Count -gt 0) {
       Write-Warning "Packages needing manual retry: $($failed -join ', ')"
       node scripts/state-tracker.mjs set 02 WARN ("Retry needed: " + ($failed -join ","))
   }
   ```

2. **Làm mới biến môi trường `PATH` trực tiếp trong phiên hiện tại (Không cần đóng Terminal):**
   ```powershell
   $machinePath = [Environment]::GetEnvironmentVariable("Path", "Machine")
   $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
   $extraBins = @(
       "$env:USERPROFILE\.bun\bin",
       "$env:USERPROFILE\.local\bin",
       "$env:USERPROFILE\.cargo\bin",
       "$env:APPDATA\npm",
       "C:\Program Files\Git\cmd",
       "C:\Program Files\nodejs",
       "C:\Program Files\PowerShell\7",
       "C:\Program Files\7-Zip"
   ) | Where-Object { Test-Path $_ }
   $env:Path = (($machinePath, $userPath, ($extraBins -join ";")) -join ";")
   ```

3. **Khởi tạo Toolchain Rust mặc định (nếu `rustup-init` vừa cài):**
   ```powershell
   if (Get-Command rustup -ErrorAction SilentlyContinue) {
       rustup default stable
   }
   & npm install -g pnpm@12.18.0
   ```

4. **Render cấu hình `.gitconfig` chuẩn & cấu hình `pnpm` / môi trường dữ liệu:**
   ```powershell
   node scripts/state-tracker.mjs init
   node scripts/state-tracker.mjs set 01 PASS "Confirmed machine-profile.json"
   node scripts/render-templates.mjs --profile .local-state/machine-profile.json --src templates/gitconfig.tmpl --dest "$env:USERPROFILE\.gitconfig"

   $prof = Get-Content ".local-state/machine-profile.json" -Raw -Encoding UTF8 | ConvertFrom-Json
   [Environment]::SetEnvironmentVariable("PNPM_STORE_DIR", "$($prof.dataRoot)\.pnpm-store", "User")
   [Environment]::SetEnvironmentVariable("OLLAMA_MODELS", "$($prof.dataRoot)\ollama-models", "User")
   ```

## Verification

Chạy kiểm tra phiên bản thực tế của toàn bộ runtime nền tảng:
```powershell
foreach ($cmd in @("git", "pwsh", "node", "npm", "pnpm", "bun", "python", "uv", "go", "cargo", "7z", "dotnet")) {
    $c = Get-Command $cmd -ErrorAction SilentlyContinue
    if (-not $c) { throw "Missing required core runtime binary: $cmd" }
    Write-Host "[OK] $cmd -> $($c.Source)"
}
node --version
python --version
```

## Checkpoint

Chỉ sau khi toàn bộ các binary bắt buộc ở bước Verification trả kết quả `[OK]`, cập nhật trạng thái:
```powershell
node scripts/state-tracker.mjs set 02 PASS "Core runtimes, compilers, and gitconfig verified"
```
