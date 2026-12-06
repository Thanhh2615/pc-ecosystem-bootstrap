# Universal AI Bootstrap Instructions (`AGENTS.md`)

Bạn đang làm việc bên trong kho lưu trữ **`pc-ecosystem-bootstrap`** — bộ khung tự động cài đặt và khôi phục toàn diện máy trạm Windows 11.

## 1. Điều hướng Kỹ năng Bắt buộc

- **Khi người dùng yêu cầu cài đặt máy mới, tiếp tục cài đặt sau khi khởi động lại, hoặc khôi phục hệ sinh thái:** Đọc và làm theo **chính xác** [.agents/skills/00-ecosystem-orchestrator/SKILL.md](.agents/skills/00-ecosystem-orchestrator/SKILL.md).
- **Khi người dùng ở trên máy chủ hiện tại và yêu cầu cập nhật danh mục phần mềm hoặc đóng gói bản sao lưu Vault mới lên GitHub:** Đọc và làm theo [.agents/skills/09-sync-and-update-vault/SKILL.md](.agents/skills/09-sync-and-update-vault/SKILL.md).
- **Khi người dùng chỉ muốn cài lẻ một tầng cụ thể (ví dụ chỉ cài Kubernetes/Apps hoặc chỉ cấu hình MCPs):** Đọc trước `.local-state/machine-profile.json` (nếu chưa có thì chạy [.agents/skills/01-preflight-and-machine-map/SKILL.md](.agents/skills/01-preflight-and-machine-map/SKILL.md)), sau đó chạy đúng Skill của tầng đó.

## 2. Các Nguyên tắc Bất biến (Hard Guardrails)

1. **Cấm tuyệt đối nhận mật khẩu qua Chat:** Không bao giờ yêu cầu người dùng gõ mật khẩu giải mã Vault, API key hay token vào khung hội thoại chat (`never ask the user to type any passphrase or secret in chat`). Mọi thao tác mã hoá/giải mã `vault-crypto.mjs` bắt buộc chạy qua cửa sổ TTY tương tác riêng để người dùng tự nhập ẩn.
2. **Tương thích Windows PowerShell 5.1 & PowerShell 7:** Trước khi Pha `02` cài xong `pwsh`, máy Windows mới chỉ có Windows PowerShell 5.1 (`powershell.exe`). Không dùng toán tử `&&` hoặc `||` trong phiên PowerShell 5.1; dùng `; if ($LASTEXITCODE -ne 0) { ... }`.
3. **Không dùng đường dẫn cứng:** Mọi cấu hình sinh ra phải đi qua `node scripts/render-templates.mjs` dựa trên `.local-state/machine-profile.json`. Không bao giờ giả định tên user là cố định hay máy đích bắt buộc có ổ cứng vật lý `D:`.
4. **Tính bất biến & Phục hồi (Idempotency & Checkpoints):** Cuối mỗi pha `01`..`08`, bắt buộc cập nhật trạng thái vào `.local-state/state.json` thông qua `node scripts/state-tracker.mjs` chỉ sau khi bước `## Verification` của pha đó thành công thực tế.
5. **Bảo vệ Public Repo:** Trước mọi lệnh `git commit` trong repo này, luôn chạy `npm run scan` (`node scripts/scan-secrets.mjs --dir .`) và đảm bảo `0 violations`.
