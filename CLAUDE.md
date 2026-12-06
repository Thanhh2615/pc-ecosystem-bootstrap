# Claude Code Entrypoint (`CLAUDE.md`)

Tài liệu này định tuyến Claude Code CLI & Desktop vào quy trình chuẩn của kho lưu trữ `pc-ecosystem-bootstrap`.

## Quy tắc Thực thi

1. Đọc và tuân thủ đầy đủ [AGENTS.md](AGENTS.md).
2. Khi cài đặt hệ sinh thái trên PC mới (hoặc chạy tiếp sau khi khởi động lại máy), đọc [.agents/skills/00-ecosystem-orchestrator/SKILL.md](.agents/skills/00-ecosystem-orchestrator/SKILL.md).
3. Khi đồng bộ cấu hình mới từ PC chính lên GitHub & Private Vault, đọc [.agents/skills/09-sync-and-update-vault/SKILL.md](.agents/skills/09-sync-and-update-vault/SKILL.md).
4. **Bảo mật tuyệt đối:** Không bao giờ yêu cầu người dùng dán mật khẩu giải mã (`passphrase`) vào khung chat (`never ask the user to enter a passphrase in chat`). Mọi lệnh giải mã/mã hoá phải mở cửa sổ console trực tiếp cho người dùng nhập ẩn.
