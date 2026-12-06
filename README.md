# PC Ecosystem Bootstrap (`pc-ecosystem-bootstrap`)

Hệ thống **Public Bootstrap Engine + 10 Autonomous AI Skills** giúp di chuyển và cài đặt tự động toàn bộ hệ sinh thái máy trạm Windows 11 (Runtimes, Compilers, Docker & Kubernetes, Databases, CLI Powertools, IDEs, Multi-Agent AI Harnesses `Antigravity` / `Orca` / `Hermes` / `OMP` / `Pi` / `Codex` / `Claude` / `OpenCode` / `OmO` / `DSH` / `Multigravity`, 95+ Skills, Rules, Plugins, 20 MCP Servers, Private Encrypted Vault và 12 PM2 Gateways).

---

## Khởi động Nhanh trên Máy Windows 11 Mới Tinh (Chỉ 3 Bước)

### Bước 1: Mở PowerShell (Run as Administrator) và chạy lệnh mồi

```powershell
winget install --id Git.Git -e --accept-source-agreements --accept-package-agreements
winget install --id GitHub.cli -e --accept-source-agreements --accept-package-agreements
winget install --id Google.Antigravity -e --accept-source-agreements --accept-package-agreements
```

*(Đóng và mở lại PowerShell để nạp `PATH`, hoặc cài bất kỳ AI Agent nào bạn thích như `Codex`, `Claude Code`, `OpenCode`).*

### Bước 2: Clone Public Repo này về máy

```powershell
$TargetRoot = if (Test-Path "D:\") { "D:\electron-project" } else { "C:\Workstation\electron-project" }
New-Item -ItemType Directory -Path $TargetRoot -Force | Out-Null
git clone https://github.com/Thanhh2615/pc-ecosystem-bootstrap.git "$TargetRoot\pc-ecosystem-bootstrap"
```

### Bước 3: Mở AI Agent tại thư mục `pc-ecosystem-bootstrap` và giao việc

Mở Antigravity / Codex / Claude Code / OMP / OpenCode trỏ vào thư mục `pc-ecosystem-bootstrap` vừa clone, gõ đúng câu lệnh:

> **Đọc `AGENTS.md` và thực thi skill `00-ecosystem-orchestrator` để cài đặt trọn bộ hệ sinh thái cho máy tính này.**

Con AI trên máy mới sẽ tự đọc tiến độ, kiểm tra lỗi và cài đặt tuần tự từ **Pha `01` đến Pha `08`**, chỉ dừng lại hỏi bạn đúng **2 lần**:
1. **Đầu Pha `01`:** Chốt ổ đĩa dữ liệu (`D:` hay `C:\Workstation` / `subst D:`) và gói phần mềm (`full`, `essential`, hoặc `custom`).
2. **Đầu Pha `07`:** Đăng nhập `gh auth login` và tự gõ mật khẩu giải mã vào cửa sổ TTY riêng để mở khoá 2 gói từ Private Vault (`Thanhh2615/pc-ecosystem-vault`).

---

## Kiến trúc 3 Kho Lưu Trữ (Zero-Secret Architecture)

1. **`Thanhh2615/pc-ecosystem-bootstrap` (PUBLIC — Repo này):** Chứa Manifests, Templates đường dẫn động (`{{USER_HOME}}`, `{{DATA_ROOT}}`), bộ mã hoá `PCEV1` (`scrypt` + `AES-256-GCM` 0 phụ thuộc ngoài), chốt chặn `scan-secrets.mjs` và **10 Skills (`.agents/skills/00..09`)**.
2. **`Thanhh2615/agent-skills` (Canonical Rules/Skills/MCPs):** Tự động được kéo về ở Pha `05` & `06` để nạp toàn bộ Rules, 95+ Skills và 20 MCP Server templates.
3. **`Thanhh2615/pc-ecosystem-vault` (PRIVATE GitHub Releases):** Lưu trữ 2 gói nén đã lọc sạch cache/log rác và mã hoá `PCEV1`:
   - `secrets-vault.tar.gz.enc` (~10–20 MB): SQLite account pools (`.cockpit_tools`, `mfa_vault`, `.omniroute`, `9router`, `.fcc`), `.env` và `/learn` proposals.
   - `portable-assets.tar.gz.enc` (~150–300 MB): Binaries độc quyền (`mgy.exe`, `omo.exe`, `fcc-*.exe`, `*2api.exe`) và 7 dự án local nội bộ.

---

## Danh sách 10 Skills trong `.agents/skills/`

| Skill | Nhiệm vụ |
|---|---|
| [00-ecosystem-orchestrator](.agents/skills/00-ecosystem-orchestrator/SKILL.md) | Tổng chỉ huy: đọc `.local-state/state.json`, điều phối tuần tự `01` → `08` và resume sau reboot |
| [01-preflight-and-machine-map](.agents/skills/01-preflight-and-machine-map/SKILL.md) | Khảo sát OS/ổ đĩa, hỏi cấu hình Cổng 1 và sinh `.local-state/machine-profile.json` |
| [02-core-runtimes-toolchains](.agents/skills/02-core-runtimes-toolchains/SKILL.md) | Cài `pwsh` 7, Git, Node 24, `fnm`, Python 3.14, `uv`, Bun, Go, Rust, CMake, Ninja, 7zip, VS C++ Build Tools, WSL2 |
| [03-desktop-apps-and-ides](.agents/skills/03-desktop-apps-and-ides/SKILL.md) | Cài Docker, Kubernetes (`kubectl`, `helm`, `k9s`, `Lens`, `minikube`), DB/API, CLI Powertools, IDEs, Security & Extensions |
| [04-ai-harnesses-and-clis](.agents/skills/04-ai-harnesses-and-clis/SKILL.md) | Cài `OMP`, `Pi`, `Hermes` (+ NTFS junction), `Claude`, `OpenCode`, `OmniRoute`, `9Router`, `Serena`, `Craft`, `REA`, `CodeQL` & Shims |
| [05-rules-skills-plugins-hooks](.agents/skills/05-rules-skills-plugins-hooks/SKILL.md) | Clone `agent-skills`, phân phối Rules, 95+ Skills, Plugins, Research Repos & Hooks |
| [06-mcp-servers-provisioning](.agents/skills/06-mcp-servers-provisioning/SKILL.md) | Cấu hình đường dẫn động cho 20 MCP Servers (7 stdio + 13 HTTP/Remote) trên mọi Harness |
| [07-vault-and-local-projects](.agents/skills/07-vault-and-local-projects/SKILL.md) | Tải & giải mã 2 gói `.enc` từ Private Vault qua TTY an toàn, khôi phục DBs & 7 dự án local |
| [08-gateways-pm2-and-verify](.agents/skills/08-gateways-pm2-and-verify/SKILL.md) | Khởi chạy 12 PM2 background services, đăng ký startup & chạy `doctor-verify.ps1` kiểm định 7 tầng |
| [09-sync-and-update-vault](.agents/skills/09-sync-and-update-vault/SKILL.md) | Dành cho máy chủ đang dùng: cập nhật manifests, quét zero-secret & đẩy bản Release Vault mới |

## Kiểm thử & Quét Bảo mật

```powershell
npm test
npm run scan
```
