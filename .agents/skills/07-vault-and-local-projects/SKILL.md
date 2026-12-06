---
name: 07-vault-and-local-projects
description: Authenticate GitHub CLI, download encrypted PCEV1 archives from Thanhh2615/pc-ecosystem-vault, decrypt via isolated interactive TTY (zero passphrase exposure to AI), and restore SQLite DBs, custom binaries, and 7 local projects. Use as Phase 07 of PC bootstrap.
---

# 07 — Private Vault Decryption, Account Pools & Local Projects Restore

## Preconditions

- Pha `02`..`06` đã hoàn tất.
- **QUY TẮC AN NINH TỐI THƯỢNG:** Tuyệt đối **KHÔNG BAO GIỜ** hỏi người dùng nhập mật khẩu giải mã vào khung chat! Mọi bước giải mã bắt buộc mở cửa sổ console riêng (`Start-Process powershell -Wait`) sử dụng `Read-Host -AsSecureString` bên trong [scripts/vault-crypto.mjs](../../../scripts/vault-crypto.mjs).

## Procedure

1. **Cổng Tương tác #2A — Kiểm tra đăng nhập GitHub (`gh auth status`):**
   ```powershell
   & gh auth status
   ```
   - Nếu chưa đăng nhập vào tài khoản có quyền đọc repo Private `Thanhh2615/pc-ecosystem-vault`, mở cửa sổ đăng nhập tương tác cho người dùng:
     ```powershell
     Start-Process powershell -Wait -ArgumentList "-NoProfile", "-Command", "gh auth login"
     ```
   - Nếu người dùng chọn chế độ **Cài trắng 100% không nạp Vault cũ**, đánh dấu `node scripts/state-tracker.mjs set 07 SKIPPED "User opted for clean login without old vault"` rồi chuyển thẳng sang Pha `08`.

2. **Tải 2 gói mã hoá mới nhất từ GitHub Releases của `pc-ecosystem-vault` & Kiểm tra SHA-256:**
   ```powershell
   $prof = Get-Content ".local-state/machine-profile.json" -Raw -Encoding UTF8 | ConvertFrom-Json
   $dlDir = ".local-state\vault-download"
   New-Item -ItemType Directory -Path $dlDir -Force | Out-Null

   & gh release download --repo $prof.vaultRepo --dir $dlDir --clobber
   $shaSpec = Get-Content "$dlDir\vault-manifest.sha256.json" -Raw -Encoding UTF8 | ConvertFrom-Json
   foreach ($entry in $shaSpec.archives) {
       $filePath = Join-Path $dlDir $entry.name
       $actual = (Get-FileHash -LiteralPath $filePath -Algorithm SHA256).Hash.ToLowerInvariant()
       if ($actual -ne $entry.sha256.ToLowerInvariant()) {
           throw "SHA-256 mismatch on $($entry.name)! Expected $($entry.sha256), got $actual"
       }
       Write-Host "[SHA-256 OK] $($entry.name)"
   }
   ```

3. **Cổng Tương tác #2B — Mở cửa sổ TTY cô lập để người dùng tự nhập Passphrase giải mã:**
   Thông báo cho người dùng rằng một cửa sổ PowerShell riêng đang bật lên để họ tự nhập mật khẩu giải mã ẩn cho 2 gói `secrets-vault.tar.gz.enc` và `portable-assets.tar.gz.enc`:
   ```powershell
   $unpackRoot = (Resolve-Path ".local-state").Path + "\vault-unpacked"
   New-Item -ItemType Directory -Path "$unpackRoot\secrets", "$unpackRoot\portable" -Force | Out-Null
   $cryptoCli = (Resolve-Path "scripts/vault-crypto.mjs").Path
   $secEnc = (Resolve-Path "$dlDir\secrets-vault.tar.gz.enc").Path
   $portEnc = (Resolve-Path "$dlDir\portable-assets.tar.gz.enc").Path

   $ttyCmd = "Write-Host '=== Decrypting secrets-vault.tar.gz.enc ===' -ForegroundColor Cyan; " +
             "node `"$cryptoCli`" decrypt --in `"$secEnc`" --out `"$unpackRoot\secrets`"; " +
             "if (`$LASTEXITCODE -ne 0) { Read-Host 'Decryption failed. Press Enter'; exit 1 }; " +
             "Write-Host '=== Decrypting portable-assets.tar.gz.enc ===' -ForegroundColor Cyan; " +
             "node `"$cryptoCli`" decrypt --in `"$portEnc`" --out `"$unpackRoot\portable`"; " +
             "exit `$LASTEXITCODE"

   $proc = Start-Process powershell -Wait -PassThru -ArgumentList "-NoProfile", "-Command", $ttyCmd
   if ($proc.ExitCode -ne 0) { throw "Interactive TTY decryption exited with code $($proc.ExitCode)" }
   ```

4. **Phân bổ dữ liệu đã giải mã về đúng đường dẫn máy đích & Xoá ngay bản tạm plaintext:**
   ```powershell
   try {
       # 1. Bung Secrets & SQLite States (.cockpit_tools, .omniroute, 9router, .fcc, .zen-proxy, .multigravity, proposals)
       if (Test-Path "$unpackRoot\secrets\home") {
           Copy-Item "$unpackRoot\secrets\home\*" $prof.userHome -Recurse -Force
       }
       if (Test-Path "$unpackRoot\secrets\appdata") {
           Copy-Item "$unpackRoot\secrets\appdata\*" $prof.roamingAppData -Recurse -Force
       }

       # 2. Bung Custom Binaries & 7 Dự án Local từ portable-assets
       if (Test-Path "$unpackRoot\portable\bin") {
           New-Item -ItemType Directory -Path "$($prof.userHome)\.local\bin" -Force | Out-Null
           Copy-Item "$unpackRoot\portable\bin\*" "$($prof.userHome)\.local\bin" -Force
       }
       if (Test-Path "$unpackRoot\portable\gateways\opencode2api.exe") {
           New-Item -ItemType Directory -Path "$($prof.userHome)\.opencode2api" -Force | Out-Null
           Copy-Item "$unpackRoot\portable\gateways\opencode2api.exe" "$($prof.userHome)\.opencode2api\opencode2api.exe" -Force
       }

       $vaultSpec = Get-Content "manifests/vault-spec.json" -Raw -Encoding UTF8 | ConvertFrom-Json
       foreach ($proj in $vaultSpec.portableAssets.localProjects) {
           $srcProj = Join-Path "$unpackRoot\portable" ($proj.archiveRel -replace '/', '\')
           $destProj = $proj.source.Replace("{{DATA_ROOT}}", $prof.dataRoot).Replace("{{USER_HOME}}", $prof.userHome)
           if (Test-Path $srcProj) {
               New-Item -ItemType Directory -Path $destProj -Force | Out-Null
               Copy-Item "$srcProj\*" $destProj -Recurse -Force
           }
       }

       # 3. Tạo đủ các NTFS Junctions (.antigravity_cockpit, .pg0)
       New-Item -ItemType Directory -Path "$($prof.userHome)\.cockpit_tools", "$($prof.dataRoot)\Vitech\hindsight\pg0" -Force | Out-Null
       if (-not (Test-Path "$($prof.userHome)\.antigravity_cockpit")) {
           New-Item -ItemType Junction -Path "$($prof.userHome)\.antigravity_cockpit" -Target "$($prof.userHome)\.cockpit_tools" | Out-Null
       }
       if (-not (Test-Path "$($prof.userHome)\.pg0")) {
           New-Item -ItemType Junction -Path "$($prof.userHome)\.pg0" -Target "$($prof.dataRoot)\Vitech\hindsight\pg0" | Out-Null
       }
   } finally {
       Remove-Item -LiteralPath $unpackRoot -Recurse -Force -ErrorAction SilentlyContinue
   }
   ```

5. **Clone các Repo Cá nhân & AI Gateways còn lại trong [manifests/git-repositories.json](../../../manifests/git-repositories.json):**
   Lặp qua `repositories` (như `anca`, `CustGrav`, `opencode2api`, `datanoa`, `claude2api`, `Zcode2Api`, `KiloProxy`, `trae2api-hub`, `MoonAGY`, `pi-freeflow`, `orca-autocomplete`, `g1-acq`) và `git clone` nếu thư mục đích chưa có `.git`, sau đó chép `claude2api.exe` / `zcode2api.exe` vào đúng thư mục repo vừa clone.

## Verification

Kiểm tra tính toàn vẹn SQLite trên các cơ sở dữ liệu trọng yếu vừa khôi phục:
```powershell
$prof = Get-Content ".local-state/machine-profile.json" -Raw | ConvertFrom-Json
if (Get-Command sqlite3 -ErrorAction SilentlyContinue) {
    foreach ($db in @("$($prof.userHome)\.omniroute\storage.sqlite", "$($prof.userHome)\.cockpit_tools\antigravity_accounts.sqlite")) {
        if (Test-Path $db) {
            $chk = & sqlite3 $db "PRAGMA integrity_check;"
            if ($chk -ne "ok") { throw "SQLite integrity check failed for $db : $chk" }
            Write-Host "[SQLite OK] $db"
        }
    }
}
```

## Checkpoint

```powershell
node scripts/state-tracker.mjs set 07 PASS "Decrypted Private Vault via isolated TTY, restored DBs, custom binaries, junctions, and 7 local projects"
```
