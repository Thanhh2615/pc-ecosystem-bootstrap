---
name: 07-vault-and-local-projects
description: Clone personal/gateway repositories, authenticate GitHub CLI, decrypt PCEV1 archives from Thanhh2615/pc-ecosystem-vault via isolated interactive TTY (zero passphrase exposure to AI), and restore SQLite DBs, custom binaries, Hermes plugins, and 7 local projects. Use as Phase 07 of PC bootstrap.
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

2. **Clone trước toàn bộ Repo Cá nhân & AI Gateways từ [manifests/git-repositories.json](../../../manifests/git-repositories.json):**
   *(Thực hiện TRƯỚC khi giải nén Vault để các thư mục như `claude2api`, `Zcode2Api`, `anca`, `CustGrav`, `opencode2api`, `datanoa` đã sẵn sàng nhận file `.exe` và `data/*.db` từ Vault!)*
   ```powershell
   $prof = Get-Content ".local-state/machine-profile.json" -Raw -Encoding UTF8 | ConvertFrom-Json
   $repoSpec = Get-Content "manifests/git-repositories.json" -Raw -Encoding UTF8 | ConvertFrom-Json
   foreach ($r in $repoSpec.repositories) {
       $dest = $r.dest.Replace("{{DATA_ROOT}}", $prof.dataRoot).Replace("{{USER_HOME}}", $prof.userHome)
       if (-not (Test-Path "$dest\.git")) {
           New-Item -ItemType Directory -Path (Split-Path -Parent $dest) -Force | Out-Null
           & git clone $r.url $dest
       }
   }
   ```

3. **Tải 2 gói mã hoá mới nhất từ `pc-ecosystem-vault` & Kiểm tra SHA-256:**
   ```powershell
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

4. **Cổng Tương tác #2B — Mở cửa sổ TTY cô lập để người dùng tự nhập Passphrase giải mã:**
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

5. **Phân bổ trọn vẹn dữ liệu đã giải mã (DBs, Binaries `*2api.exe`, Hermes Plugins & 7 Dự án Local) trước khi xoá `$unpackRoot`:**
   ```powershell
   try {
       # 1. Bung Secrets & SQLite States (Cockpit accounts/indices/key, WAL-slimmed OmniRoute & 9Router, Codex/Gemini auth, Anca, claude2api, Zcode2Api)
       if (Test-Path "$unpackRoot\secrets\home") { Copy-Item "$unpackRoot\secrets\home\*" $prof.userHome -Recurse -Force }
       if (Test-Path "$unpackRoot\secrets\appdata") { Copy-Item "$unpackRoot\secrets\appdata\*" $prof.roamingAppData -Recurse -Force }
       if (Test-Path "$unpackRoot\secrets\dataroot") { Copy-Item "$unpackRoot\secrets\dataroot\*" "$($prof.dataRoot)\" -Recurse -Force }

       # 1b. Boc lai khoa DPAPI Chromium OSCrypt (v10) cho Anca theo Windows profile may moi va xoa khoa tam
       $vaultSpec = Get-Content "manifests/vault-spec.json" -Raw -Encoding UTF8 | ConvertFrom-Json
       foreach ($exp in @($vaultSpec.secretsVault.dpapiOscryptExports)) {
           $appDir = Join-Path $prof.roamingAppData $exp.targetAppDataRel
           if (Test-Path -LiteralPath $appDir) {
               & powershell -NoProfile -ExecutionPolicy Bypass -File "scripts/dpapi-oscrypt.ps1" -Action Rewrap -AppDataDir $appDir -SkipIfMissing
               if ($LASTEXITCODE -ne 0) { throw "DPAPI OSCrypt rewrap failed for $($exp.targetAppDataRel)" }
           }
       }

       # 2. Bung toàn bộ Custom Binaries (mgy, omo, 14 fcc-*.exe, fcc-update*, opencode2api.exe, claude2api.exe, zcode2api.exe)
       if (Test-Path "$unpackRoot\portable\bin") {
           New-Item -ItemType Directory -Path "$($prof.userHome)\.local\bin" -Force | Out-Null
           Copy-Item "$unpackRoot\portable\bin\*" "$($prof.userHome)\.local\bin" -Force
       }
       foreach ($gwMap in @(
           @("$unpackRoot\portable\gateways\opencode2api.exe", "$($prof.userHome)\.opencode2api\opencode2api.exe"),
           @("$unpackRoot\portable\gateways\claude2api.exe", "$($prof.dataRoot)\electron-project\claude2api\claude2api.exe"),
           @("$unpackRoot\portable\gateways\zcode2api.exe", "$($prof.dataRoot)\electron-project\Zcode2Api\zcode2api.exe"),
           @("$unpackRoot\portable\gateways\unified2api.exe", "$($prof.dataRoot)\electron-project\unified2api\unified2api.exe")
       )) {
           if (Test-Path $gwMap[0]) {
               New-Item -ItemType Directory -Path (Split-Path -Parent $gwMap[1]) -Force | Out-Null
               Copy-Item $gwMap[0] $gwMap[1] -Force
           }
       }

       # 3. Bung Hermes plugins & desktop-plugins (anca-cockpit, memory-wiki...)
       if (Test-Path "$unpackRoot\portable\hermes") {
           New-Item -ItemType Directory -Path "$($prof.dataRoot)\hermes" -Force | Out-Null
           Copy-Item "$unpackRoot\portable\hermes\*" "$($prof.dataRoot)\hermes" -Recurse -Force
       }

       # 4. Bung 7 Dự án Local nội bộ
       foreach ($proj in $vaultSpec.portableAssets.localProjects) {
           $srcProj = Join-Path "$unpackRoot\portable" ($proj.archiveRel -replace '/', '\')
           $destProj = $proj.source.Replace("{{DATA_ROOT}}", $prof.dataRoot).Replace("{{USER_HOME}}", $prof.userHome)
           if (Test-Path $srcProj) {
               New-Item -ItemType Directory -Path $destProj -Force | Out-Null
               Copy-Item "$srcProj\*" $destProj -Recurse -Force
           }
       }

       # 5. Đảm bảo thư mục .cockpit_tools thật, junction .pg0, và gỡ legacy .antigravity_cockpit junction (gây lỗi ERROR_UNTRUSTED_MOUNT_POINT khi MSI update)
       New-Item -ItemType Directory -Path "$($prof.userHome)\.cockpit_tools", "$($prof.dataRoot)\Vitech\hindsight\pg0" -Force | Out-Null
       $cockpitToolsItem = Get-Item -LiteralPath "$($prof.userHome)\.cockpit_tools" -Force -ErrorAction SilentlyContinue
       $legacyCockpit = "$($prof.userHome)\.antigravity_cockpit"
       $legacyCockpitItem = Get-Item -LiteralPath $legacyCockpit -Force -ErrorAction SilentlyContinue
       if ($cockpitToolsItem -and (-not ($cockpitToolsItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) -and $legacyCockpitItem -and ($legacyCockpitItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
           [IO.Directory]::Delete($legacyCockpit, $false)
       }
       if (-not (Test-Path "$($prof.userHome)\.pg0")) {
           New-Item -ItemType Junction -Path "$($prof.userHome)\.pg0" -Target "$($prof.dataRoot)\Vitech\hindsight\pg0" | Out-Null
       }
   } finally {
       Remove-Item -LiteralPath $unpackRoot -Recurse -Force -ErrorAction SilentlyContinue
   }
   ```

## Verification

```powershell
$prof = Get-Content ".local-state/machine-profile.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$dbChecks = @(
    "$($prof.userHome)\.omniroute\storage.sqlite",
    "$($prof.userHome)\.cockpit_tools\antigravity_accounts.sqlite",
    "$($prof.userHome)\.cockpit_tools\codex_accounts.sqlite",
    "$($prof.roamingAppData)\9router\db\data.sqlite",
    "$($prof.roamingAppData)\anca\database.sqlite",
    "$($prof.dataRoot)\electron-project\unified2api\data\claude\app.db",
    "$($prof.dataRoot)\electron-project\unified2api\data\gemini\gemini.db",
    "$($prof.dataRoot)\electron-project\unified2api\data\chatgpt\chatgpt.db"
)
foreach ($db in $dbChecks) {
    if (-not (Test-Path -LiteralPath $db)) { continue }
    if (Get-Command sqlite3 -ErrorAction SilentlyContinue) {
        $chk = & sqlite3 $db "PRAGMA integrity_check;"
        if ($chk -ne "ok") { throw "SQLite integrity check failed for $db : $chk" }
    } elseif (Get-Command python -ErrorAction SilentlyContinue) {
        $chk = & python -c "import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); print(c.execute('PRAGMA integrity_check;').fetchone()[0])" $db
        if ($chk -ne "ok") { throw "Python SQLite integrity check failed for $db : $chk" }
    }
    Write-Host "[SQLite OK] $db"
}
if (Test-Path -LiteralPath "$($prof.roamingAppData)\anca\.portable-oscrypt-key.bin") {
    throw "Portable OSCrypt key still exists after Rewrap; aborting for safety"
}
```

## Checkpoint

```powershell
node scripts/state-tracker.mjs set 07 PASS "Cloned repos, decrypted Vault via TTY, and restored DBs, *2api binaries, Hermes plugins, and 7 local projects"
```
