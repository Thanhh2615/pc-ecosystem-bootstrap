---
name: 00-ecosystem-orchestrator
description: Orchestrate end-to-end Windows PC ecosystem installation and recovery across phases 01 to 08 with state checkpointing. Use when setting up a new PC, resuming after reboot, or when the user asks to "cài đặt toàn bộ hệ sinh thái", "chạy bootstrap máy mới", or "tiếp tục cài máy".
---

# 00 — Ecosystem Master Orchestrator

## What This Skill Does

Điều phối toàn bộ quá trình cài đặt và khôi phục hệ sinh thái 7 tầng trên PC Windows mới theo thứ tự chặt chẽ từ **Pha `01` đến Pha `08`**, tự động bỏ qua các pha đã hoàn tất (`PASS`) trong `.local-state/state.json` khi người dùng khởi động lại máy giữa chừng.

## Execution Order & Skill Map

1. **`01` — [01-preflight-and-machine-map](../01-preflight-and-machine-map/SKILL.md):** Khảo sát máy đích, hỏi người dùng tại **Cổng Tương tác #1** (chọn `dataRoot`, `installProfile`, `gitUserEmail`), sinh `.local-state/machine-profile.json`.
2. **`02` — [02-core-runtimes-toolchains](../02-core-runtimes-toolchains/SKILL.md):** Cài đặt Runtimes & Compilers cốt lõi (`pwsh` 7, Git, Node 24, `fnm`, Python 3.14, `uv`, Bun, Go, Rust, CMake, Ninja, 7zip, VS C++ Build Tools + Windows SDK, .NET 10, WSL2).
3. **`03` — [03-desktop-apps-and-ides](../03-desktop-apps-and-ides/SKILL.md):** Cài đặt Docker, bộ công cụ Kubernetes (`kubectl`, `helm`, `k9s`, `Lens`, `minikube`, `kind`, `lazydocker`), Databases/API, CLI Powertools, IDEs, AI Desktop Apps, Security/Mobile tools, Windows PowerToys/Everything và toàn bộ IDE Extensions.
4. **`04` — [04-ai-harnesses-and-clis](../04-ai-harnesses-and-clis/SKILL.md):** Cài đặt toàn bộ AI Harnesses (`OMP`, `Pi`, `Hermes` kèm NTFS junction, `Claude Code`, `OpenCode`, `OmniRoute`, `9Router`, `DSH`, `Command Code`, `Serena`, `Graphify`, `Semgrep`, `Craft-Anything`, `REA`, `CodeQL`) và bộ role wrappers `~/.local/bin/*-coder.ps1`.
5. **`05` — [05-rules-skills-plugins-hooks](../05-rules-skills-plugins-hooks/SKILL.md):** Clone `Thanhh2615/agent-skills`, phân phối toàn bộ `Rules/`, 95+ `Skills/`, junctions, OMP plugins/research repos, Pi `workers.json` + extension đặt tên phiên tiếng Việt, Codex worker profiles và Lifecycle Hooks.
6. **`06` — [06-mcp-servers-provisioning](../06-mcp-servers-provisioning/SKILL.md):** Cấu hình đường dẫn động cho 20 MCP Servers (7 stdio + 13 HTTP/Remote) trên toàn bộ AI Harnesses.
7. **`07` — [07-vault-and-local-projects](../07-vault-and-local-projects/SKILL.md):** Dừng tại **Cổng Tương tác #2** để người dùng `gh auth login` và tự gõ mật khẩu giải mã trên cửa sổ TTY riêng; bung SQLite DBs/configs, binaries độc quyền (`mgy.exe`, `omo.exe`, `fcc-*.exe`, `*2api.exe`) và 7 dự án local nội bộ.
8. **`08` — [08-gateways-pm2-and-verify](../08-gateways-pm2-and-verify/SKILL.md):** Render `ecosystem.config.cjs`, khởi chạy 12 PM2 background services, đăng ký startup và chạy `scripts/doctor-verify.ps1` xuất biên bản nghiệm thu 7 tầng.

## Orchestration Procedure

1. **Kiểm tra trạng thái hiện tại:**
   - Nếu máy mới chưa có `node` (trước Pha `02`), kiểm tra sự tồn tại của `.local-state/state.json` bằng PowerShell `Test-Path .local-state/state.json`. Nếu chưa có, bắt đầu ngay từ **Pha `01`**.
   - Ngay khi đã có `node` (từ cuối Pha `02` trở đi), chạy:
     ```powershell
     node scripts/state-tracker.mjs init
     node scripts/state-tracker.mjs get
     ```
   - Đọc trường `nextPendingPhase` trong JSON trả về và mở đúng file `SKILL.md` của pha đó.
2. **Thực thi liên tục không ngắt quãng thừa:**
   - Chuyển thẳng từ pha vừa `PASS` sang pha kế tiếp mà không hỏi câu vô nghĩa kiểu *"Bạn có muốn làm tiếp pha sau không?"*.
   - **Chỉ dừng chờ người dùng ở đúng 3 tình huống:**
     - **Cổng #1 (Đầu Pha `01`):** Hỏi cấu hình ổ đĩa `dataRoot` & `installProfile` nếu `.local-state/machine-profile.json` chưa tồn tại.
     - **Yêu cầu Reboot hệ điều hành:** Nếu WSL2 / Docker Desktop yêu cầu khởi động lại Windows trước khi chạy daemon, lưu rõ trạng thái vào `state-tracker.mjs` và hướng dẫn người dùng khởi động lại rồi gọi lại `00-ecosystem-orchestrator`.
     - **Cổng #2 (Đầu Pha `07`):** Khi cần người dùng xác thực `gh auth login` hoặc nhập mật khẩu giải mã Vault trong cửa sổ PowerShell riêng.
3. **Báo cáo tổng kết cuối cùng:**
   - Sau khi Pha `08` hoàn tất, trình bày bảng tổng hợp 7 tầng từ `doctor-verify.ps1`, danh sách các ứng dụng cài rời trong `manifests/manual-installers.json` (nếu người dùng cần dùng đến) và danh sách các MCP Remote cần nhấn nút **Connect (OAuth)** lần đầu trên giao diện.
