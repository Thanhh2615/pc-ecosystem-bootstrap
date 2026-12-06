---
name: 01-preflight-and-machine-map
description: Inspect the target Windows PC hardware, drives, privileges, and winget readiness, then create .local-state/machine-profile.json. Use as Phase 01 of new workstation setup or when configuring path mappings.
---

# 01 — Preflight & Dynamic Machine Map

## Preconditions

- Đang chạy trên Windows 10/11 x64 bên trong thư mục gốc của repo `pc-ecosystem-bootstrap`.
- Có quyền PowerShell thực thi lệnh kiểm tra ổ đĩa và `winget`.

## Procedure

1. **Khảo sát nhanh thông số máy đích (Read-Only):**
   Chạy lệnh PowerShell sau (tương thích cả PowerShell 5.1):
   ```powershell
   $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
   $drives = Get-PSDrive -PSProvider FileSystem | Select-Object Name, Root, @{N='FreeGB';E={[math]::Round($_.Free/1GB,1)}}
   $wingetCmd = Get-Command winget -ErrorAction SilentlyContinue
   "Admin=$isAdmin | UserProfile=$env:USERPROFILE | Winget=$([bool]$wingetCmd)"
   $drives | Format-Table -AutoSize
   ```
   - Nếu chưa có `winget`, hướng dẫn người dùng mở **Microsoft Store → cập nhật App Installer** trước khi tiếp tục.
   - Khuyến nghị bật **Windows Developer Mode** (`reg add "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock" /t REG_DWORD /f /v "AllowDevelopmentWithoutDevLicense" /d "1"` nếu đang chạy quyền Admin) để tạo Symlink/Junction mượt mà không cần nâng quyền mỗi lần.

2. **Cổng Tương tác #1 — Chốt cấu hình với người dùng (nếu `.local-state/machine-profile.json` chưa có):**
   Hỏi người dùng ngắn gọn trong **1 lượt duy nhất** 3 thông tin sau (gợi ý sẵn giá trị mặc định theo kết quả quét ổ đĩa):
   - **`dataRoot` (Ổ lưu dữ liệu & dự án):**
     - Nếu máy mới **CÓ ổ `D:\`**: Mặc định chọn `"D:"` (`dataRootMode = "physical-drive"`).
     - Nếu máy mới **CHỈ CÓ ổ `C:\`**: Cho người dùng chọn giữa ① Tạo ổ ảo `D:` bằng `subst` trỏ vào `C:\WorkstationDrive` (`dataRoot = "D:"`, `dataRootMode = "subst-drive"`) hoặc ② Ánh xạ thẳng sang thư mục `C:\Workstation` (`dataRoot = "C:\\Workstation"`, `dataRootMode = "directory-remap"`).
   - **`installProfile` (Gói phần mềm):**
     - `"full"` *(Khuyên dùng)*: Cài đầy đủ `essential` + `full` (bao gồm Docker, Kubernetes `kubectl`/`helm`/`k9s`/`Lens`/`minikube`, DB/API tools, CLI Powertools, IDEs, AI Apps, Security/Wireshark, PowerToys/Everything).
     - `"essential"`: Chỉ cài Runtimes cốt lõi + IDEs/AI Harnesses chính.
     - `"custom"`: Cài thêm cả các nhóm chuyên sâu tuỳ chọn (`optional`: Terraform, AWS/Azure CLI, Cutter, JADX, Ghidra, BurpSuite, Cursor) hoặc lọc nhóm theo yêu cầu người dùng.
   - **`gitUserEmail`:** Email cấu hình cho `.gitconfig` trên máy mới (mặc định `gitUserName = "thanhthanh2615"`).

3. **Khởi tạo thư mục gốc & ghi `.local-state/machine-profile.json`:**
   - Nếu người dùng chọn `subst-drive`, tạo `C:\WorkstationDrive`, chạy `subst D: C:\WorkstationDrive` và đăng ký tự chạy trong `HKCU:\Software\Microsoft\Windows\CurrentVersion\Run` (`SubstDriveD = "cmd.exe /c subst D: C:\WorkstationDrive"`).
   - Tạo các thư mục nền trên `dataRoot`: `electron-project`, `hermes`, `tools`, `ollama-models`, `.pnpm-store`, `orca-custom-extensions`.
   - Ghi file `.local-state/machine-profile.json` (mã hoá UTF-8 không BOM):
     ```powershell
     $profileObj = [ordered]@{
       userHome = $env:USERPROFILE.TrimEnd('\')
       localAppData = $env:LOCALAPPDATA.TrimEnd('\')
       roamingAppData = $env:APPDATA.TrimEnd('\')
       dataRoot = "<GIÁ_TRỊ_ĐÃ_CHỐT>"
       dataRootMode = "<physical-drive|subst-drive|directory-remap>"
       installProfile = "<full|essential|custom>"
       gitUserName = "thanhthanh2615"
       gitUserEmail = "<EMAIL_NGƯỜI_DÙNG>"
       internalGitlabHost = "git.internal.placeholder"
       vaultRepo = "Thanhh2615/pc-ecosystem-vault"
     }
     New-Item -ItemType Directory -Path ".local-state" -Force | Out-Null
     $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
     [IO.File]::WriteAllText((Resolve-Path ".local-state").Path + "\machine-profile.json", ($profileObj | ConvertTo-Json -Depth 4), $utf8NoBom)
     ```

## Verification

Kiểm tra file `.local-state/machine-profile.json` đọc lại được bằng `ConvertFrom-Json` và thư mục `dataRoot` thực sự truy cập/ghi file được:
```powershell
$p = Get-Content ".local-state/machine-profile.json" -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not (Test-Path "$($p.dataRoot)\electron-project")) { throw "dataRoot electron-project missing" }
"Preflight OK: userHome=$($p.userHome) | dataRoot=$($p.dataRoot) | profile=$($p.installProfile)"
```

## Checkpoint

Nếu máy đã có `node`, chạy ngay lệnh ghi dấu hoàn thành Pha `01` (nếu chưa có `node`, thực hiện lệnh này ngay sau khi cài xong Node ở bước đầu Pha `02`):
```powershell
node scripts/state-tracker.mjs set 01 PASS "Mapped dataRoot and created machine-profile.json"
```
