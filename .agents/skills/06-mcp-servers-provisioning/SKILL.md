---
name: 06-mcp-servers-provisioning
description: Provision and dynamically map paths for 20 portable MCP servers (7 local stdio + 13 remote/HTTP bridges) across Antigravity, Codex, OMP, Pi, OpenCode, OmO, Copilot, and Orca. Use as Phase 06 of PC bootstrap.
---

# 06 — Multi-Agent MCP Servers Provisioning (20 Servers)

## Preconditions

- Pha `04` (đã clone `craft-anything`, `rea`, cài `serena`) và Pha `05` (đã clone `Thanhh2615/agent-skills`) đạt `PASS`.
- Nguồn cấu hình sạch đọc từ `{{DATA_ROOT}}\electron-project\agent-skills\MCPs\tool-presets\` và `mcp-essential-*.json`.

## Procedure

1. **Kiểm tra nguồn Presets trong `agent-skills/MCPs`:**
   - **7 Local Stdio MCPs:** `serena`, `rea`, `craft-anything`, `playwright`, `chrome-devtools`, `markitdown`, `external` (`agy-powertools`).
   - **13 HTTP / Remote MCPs:** `context7`, `exa`, `cloudflare`, `vercel`, `supabase`, `gitlab`, `github-mcp-server`, `figma`, `draw.io`, `mongodb-atlas`, `developer-knowledge`, `gemini-api-docs`, và local bridge `datanoa` (`http://127.0.0.1:38337/mcp`).

2. **Ánh xạ đường dẫn động và ghi cấu hình MCP cho từng AI Harness (có sao lưu `.bak`):**
   Chạy đoạn mã Node inline an toàn sau để đọc từng file preset trong `agent-skills/MCPs/tool-presets/`, thay thế mọi đường dẫn mẫu sang `userHome` / `dataRoot` thực tế của máy đích và kiểm tra cú pháp JSON hợp lệ trước khi lưu:
   ```powershell
   node -e "
     import fs from 'node:fs';
     import path from 'node:path';
     const prof = JSON.parse(fs.readFileSync('.local-state/machine-profile.json', 'utf8'));
     const presetDir = path.join(prof.dataRoot, 'electron-project', 'agent-skills', 'MCPs', 'tool-presets');
     const targets = [
       ['antigravity.json', path.join(prof.userHome, '.gemini', 'config', 'mcp_config.json')],
       ['omp.json', path.join(prof.userHome, '.omp', 'agent', 'mcp.json')],
       ['pi.json', path.join(prof.userHome, '.pi', 'agent', 'mcp.json')],
       ['opencode.json', path.join(prof.userHome, '.config', 'opencode', 'mcp.json')],
       ['omo.json', path.join(prof.userHome, '.omo', 'agent', 'mcp.json')],
       ['copilot.json', path.join(prof.userHome, '.copilot', 'mcp-config.json')]
     ];
     const homeEsc = prof.userHome.replace(/\\/g, '\\\\');
     const dataEsc = prof.dataRoot.replace(/\\/g, '\\\\');
     for (const [srcName, destPath] of targets) {
       const srcPath = path.join(presetDir, srcName);
       if (!fs.existsSync(srcPath)) continue;
       let text = fs.readFileSync(srcPath, 'utf8');
       text = text.replace(/C:\\\\Users\\\\[^\"\\\\]+/g, homeEsc).replace(/D:\\\\/g, dataEsc + '\\\\');
       JSON.parse(text);
       fs.mkdirSync(path.dirname(destPath), { recursive: true });
       if (fs.existsSync(destPath)) fs.copyFileSync(destPath, destPath + '.bak');
       fs.writeFileSync(destPath, text, 'utf8');
       console.log('[MCP OK]', destPath);
     }
   "
   ```

3. **Cài đặt Dependencies nội bộ cho `rea` và `craft-anything` (nếu cần build lần đầu):**
   ```powershell
   $prof = Get-Content ".local-state/machine-profile.json" -Raw | ConvertFrom-Json
   $reaDir = "$($prof.userHome)\.agents\tools\rea"
   if ((Test-Path "$reaDir\package.json") -and (-not (Test-Path "$reaDir\node_modules"))) {
       & npm --prefix $reaDir install --no-audit --no-fund
   }
   ```

## Verification

Xác minh các file JSON cấu hình MCP parse thành công và `serena` phản hồi lệnh CLI:
```powershell
$prof = Get-Content ".local-state/machine-profile.json" -Raw | ConvertFrom-Json
$mcpJson = "$($prof.userHome)\.gemini\config\mcp_config.json"
if (Test-Path $mcpJson) {
    $null = Get-Content $mcpJson -Raw | ConvertFrom-Json
    Write-Host "[OK] Validated JSON syntax: $mcpJson"
}
& serena --help | Select-Object -First 3
```

*Ghi chú bàn giao cuối:* Nhắc người dùng danh sách OAuth MCP cần bấm **Connect** một lần trong giao diện ứng dụng khi bắt đầu làm việc (`cloudflare`, `vercel`, `supabase`, `mongodb-atlas`, `gitlab`, `github-mcp-server`, `figma`, `context7`).

## Checkpoint

```powershell
node scripts/state-tracker.mjs set 06 PASS "Provisioned and validated MCP server presets across AI harnesses"
```
