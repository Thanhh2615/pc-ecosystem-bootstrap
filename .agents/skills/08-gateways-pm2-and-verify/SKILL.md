---
name: 08-gateways-pm2-and-verify
description: Render dynamic PM2 ecosystem configuration for 12 local AI gateways/daemons, verify script paths and port availability, start PM2 services with Windows startup persistence, and run the 7-layer Doctor verification suite. Use as Phase 08 of PC bootstrap.
---

# 08 — Local AI Gateways, PM2 Daemons & 7-Layer Doctor Verification

## Preconditions

- Các pha `01` → `07` đã hoàn tất (`PASS`, hoặc `07` ở trạng thái `SKIPPED` nếu cài trắng).
- Sử dụng [templates/pm2/ecosystem.config.cjs.tmpl](../../../templates/pm2/ecosystem.config.cjs.tmpl) và [scripts/doctor-verify.ps1](../../../scripts/doctor-verify.ps1).

## Procedure

1. **Render file cấu hình `ecosystem.config.cjs` khớp đường dẫn máy đích:**
   ```powershell
   $prof = Get-Content ".local-state/machine-profile.json" -Raw -Encoding UTF8 | ConvertFrom-Json
   $pm2ConfigDest = "$($prof.userHome)\.omniroute\ecosystem.config.cjs"
   node scripts/render-templates.mjs --profile .local-state/machine-profile.json --src templates/pm2/ecosystem.config.cjs.tmpl --dest $pm2ConfigDest
   ```

2. **Kiểm tra sự tồn tại của từng Script/Binary trong 12 PM2 Services trước khi Start:**
   Sử dụng [scripts/filter-pm2-apps.mjs](../../../scripts/filter-pm2-apps.mjs) để lọc ra các tiến trình đã có đủ binary/script trên máy đích (tránh crash nếu người dùng chọn `SKIPPED` ở Pha `07`):
   ```powershell
   $readyApps = (node scripts/filter-pm2-apps.mjs $pm2ConfigDest).Trim()
   if ($readyApps) {
       $appsList = @($readyApps -split ',' | Where-Object { $_ })
       if ($appsList -contains 'Unified2API') {
           # Unified2API replaces legacy standalone opencode2api-local / claude2api on ports 8080/8789
           $appsList = @($appsList | Where-Object { $_ -notin @('opencode2api-local', 'claude2api') })
       }
       $selectedApps = $appsList -join ','
       if ($selectedApps) {
           & pm2 start $pm2ConfigDest --only $selectedApps --update-env
           & pm2 save
       }
   }
   ```

3. **Đăng ký Tự Khởi Động cùng Windows (`pm2-windows-startup`):**
   ```powershell
   if (Get-Command pm2-startup -ErrorAction SilentlyContinue) {
       & pm2-startup install
   }
   & pm2 list
   ```

4. **Thực thi Bộ Kiểm Định Toàn Diện 7 Tầng (`doctor-verify.ps1`):**
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/doctor-verify.ps1 -ReadOnly -ProfilePath .local-state/machine-profile.json
   ```

## Verification

Chạy `doctor-verify.ps1 -Json` để xác nhận toàn bộ 7 tầng trả báo cáo hợp lệ và kiểm tra trạng thái cổng của các gateway chính (`20130` OmniRoute, `20128` 9Router, `8080` Gateway / `8081` Unified2API WebUI, `8787` Zen-Proxy):
```powershell
$jsonOut = powershell -NoProfile -ExecutionPolicy Bypass -File scripts/doctor-verify.ps1 -ReadOnly -ProfilePath .local-state/machine-profile.json -Json
$report = $jsonOut | ConvertFrom-Json
foreach ($k in $report.layers.PSObject.Properties.Name) {
    $ly = $report.layers.$k
    Write-Host ("[{0}] {1}: {2}/{3} checks PASS" -f $ly.status, $k, $ly.passed, $ly.total)
}
```

## Checkpoint

```powershell
node scripts/state-tracker.mjs set 08 PASS "PM2 gateways launched, saved, and verified across all 7 ecosystem layers"
```
