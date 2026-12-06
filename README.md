# pc-ecosystem-bootstrap

Bộ khung tự động hoá cài đặt và đồng bộ môi trường làm việc trên Windows thông qua **AI Agents**. Kho lưu trữ chỉ chứa cấu hình mẫu tổng quát, manifest phần mềm và hệ thống Skills điều phối theo từng giai đoạn (không chứa khóa bí mật hay dữ liệu cá nhân).

## Tổng quan

- **Tự động hoá theo pha (`01` → `08`):** Thiết lập tuần tự từ Runtimes, Dev Tools, Containers, IDEs, AI CLI, Rules/Skills/MCPs đến các dịch vụ nền.
- **Tương thích đa AI Agent:** Tự động nhận diện qua `AGENTS.md`, `GEMINI.md`, `CLAUDE.md`.
- **An toàn & Bất biến (Idempotent):** Tự ánh xạ đường dẫn theo máy đích, lưu tiến độ từng bước để chạy tiếp nếu khởi động lại máy, và tách biệt phần dữ liệu riêng tư qua kênh mã hoá độc lập.

---

## Khởi tạo nhanh trên máy mới

**1. Cài công cụ mồi (chạy trong PowerShell quyền Administrator):**

```powershell
winget install --id Git.Git -e --accept-source-agreements --accept-package-agreements
winget install --id GitHub.cli -e --accept-source-agreements --accept-package-agreements
winget install --id Google.Antigravity -e --accept-source-agreements --accept-package-agreements
```

**2. Tải bộ bootstrap về máy:**

```powershell
git clone https://github.com/Thanhh2615/pc-ecosystem-bootstrap.git
cd pc-ecosystem-bootstrap
```

---

## Các Prompt mẫu giao cho AI thực thi

Mở bất kỳ AI Agent nào (Antigravity, Codex, Claude Code, OpenCode, OMP...) tại thư mục `pc-ecosystem-bootstrap` và dán một trong các prompt dưới đây tuỳ nhu cầu:

### 1. Cài đặt trọn bộ cho máy mới từ đầu đến cuối
```text
Đọc AGENTS.md và chạy skill 00-ecosystem-orchestrator để khảo sát máy này, thiết lập ánh xạ đường dẫn và tự động cài đặt toàn bộ hệ sinh thái từ Pha 01 đến Pha 08. Chỉ dừng lại hỏi tôi ở bước chọn cấu hình đầu tiên và bước xác thực giải mã dữ liệu riêng.
```

### 2. Chạy tiếp sau khi khởi động lại Windows (Resume)
```text
Đọc AGENTS.md và kiểm tra tiến độ trong .local-state/state.json thông qua 00-ecosystem-orchestrator, bỏ qua các pha đã PASS và tiếp tục cài đặt ngay từ pha đang dở.
```

### 3. Chỉ cài phần mềm, Runtimes & bộ Skills/MCPs chuẩn (Bỏ qua dữ liệu riêng)
```text
Đọc AGENTS.md và chạy tuần tự từ Pha 01 đến Pha 08 qua 00-ecosystem-orchestrator với chế độ cài mới sạch: đánh dấu SKIPPED ở Pha 07 (không tải gói Vault riêng), chỉ dựng đầy đủ Runtimes, Apps, IDEs, AI Tools, Rules, Skills và MCPs.
```

### 4. Cài lẻ một thành phần cụ thể trên máy đã có sẵn môi trường
```text
Đọc AGENTS.md, khởi tạo cấu hình máy qua 01-preflight-and-machine-map (nếu chưa có), sau đó chỉ thực thi skill [điền tên pha: ví dụ 02-core-runtimes-toolchains / 03-desktop-apps-and-ides / 05-rules-skills-plugins-hooks / 06-mcp-servers-provisioning] và chạy kiểm tra xác nhận kết quả.
```

### 5. Cập nhật & đồng bộ cấu hình mới từ máy chính lên Git
```text
Đọc AGENTS.md và thực thi skill 09-sync-and-update-vault để kiểm tra bảo mật, cập nhật danh mục mới nhất lên kho chính và đóng gói bản sao lưu mã hoá mới.
```

---

## Kiểm tra nội bộ

```powershell
npm test
npm run scan
```
