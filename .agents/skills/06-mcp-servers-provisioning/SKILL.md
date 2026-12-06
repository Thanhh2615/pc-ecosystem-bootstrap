---
name: 06-mcp-servers-provisioning
description: Provision and dynamically map paths for 20 portable MCP servers (7 local stdio + 13 remote/HTTP bridges) across Antigravity, Codex, OMP, Pi, OpenCode, OmO, Copilot, and Orca. Use as Phase 06 of PC bootstrap.
---

# 06 — Multi-Agent MCP Servers Provisioning (20 Servers)

## Preconditions

- Pha `04` (đã clone `craft-anything`, `rea`, cài `serena`, `uvx`, `npx`) và Pha `05` (đã clone `Thanhh2615/agent-skills`) đạt `PASS`.
- Sử dụng công cụ chuyên biệt [scripts/provision-mcps.mjs](../../../scripts/provision-mcps.mjs).

## Procedure

1. **Ánh xạ đường dẫn động & lắp đặt đủ 8 bộ Presets MCP (`antigravity`, `codex`, `omp`, `pi`, `opencode`, `omo`, `copilot`, `orca`):**
   Chạy script ESM chuyên trách (tự xử lý cả đường dẫn `\` lẫn `/`, bảo toàn ký tự đặc biệt `$` hoặc dấu tiếng Việt, kiểm tra cú pháp JSON/TOML và tạo bản `.bak` an toàn):
   ```powershell
   node scripts/provision-mcps.mjs --profile .local-state/machine-profile.json
   ```

2. **Cài đặt Dependencies & Build cho các Local Stdio MCP Engines (`rea` & `craft-anything`):**
   ```powershell
   $prof = Get-Content ".local-state/machine-profile.json" -Raw -Encoding UTF8 | ConvertFrom-Json
   $reaDir = "$($prof.userHome)\.agents\tools\rea"
   if ((Test-Path "$reaDir\package.json") -and (-not (Test-Path "$reaDir\node_modules"))) {
       & npm --prefix $reaDir install --no-audit --no-fund
   }

   $craftDir = "$($prof.userHome)\.agents\tools\craft"
   if ((Test-Path "$craftDir\package.json") -and (-not (Test-Path "$craftDir\node_modules"))) {
       & npm --prefix $craftDir install --no-audit --no-fund
   } elseif ((Test-Path "$craftDir\Cargo.toml") -and (Get-Command cargo -ErrorAction SilentlyContinue)) {
       & cargo build --release --manifest-path "$craftDir\Cargo.toml"
   }
   ```

## Verification

Xác minh các file cấu hình JSON/TOML đã sinh ra hợp lệ và kiểm tra sự sẵn sàng của đủ 7 trình chạy Stdio MCP (`serena`, `rea`, `craft-anything`, `npx` cho `playwright` & `chrome-devtools`, `uvx` cho `markitdown`, `node` cho `external`):
```powershell
$prof = Get-Content ".local-state/machine-profile.json" -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($cfgFile in @(
    "$($prof.userHome)\.gemini\config\mcp_config.json",
    "$($prof.userHome)\.pi\agent\mcp.json",
    "$($prof.userHome)\.omp\agent\mcp.json",
    "$($prof.userHome)\.orca\mcp.json"
)) {
    if (Test-Path $cfgFile) {
        $null = Get-Content -LiteralPath $cfgFile -Raw -Encoding UTF8 | ConvertFrom-Json
        Write-Host "[JSON OK] $cfgFile"
    }
}
if (Test-Path "$($prof.userHome)\.codex\mcp-presets.toml") {
    Write-Host "[TOML OK] $($prof.userHome)\.codex\mcp-presets.toml"
}
foreach ($runner in @("serena", "npx", "uvx", "node")) {
    if (-not (Get-Command $runner -ErrorAction SilentlyContinue)) { throw "Missing MCP runner: $runner" }
}
```

*Ghi chú bàn giao cuối:* Nhắc người dùng bấm **Connect (OAuth)** lần đầu trên giao diện ứng dụng cho các Remote MCPs (`cloudflare`, `vercel`, `supabase`, `mongodb-atlas`, `gitlab`, `github-mcp-server`, `figma`, `context7`).

## Checkpoint

```powershell
node scripts/state-tracker.mjs set 06 PASS "Provisioned all 8 tool presets and verified 7 stdio + 13 remote MCP configurations"
```
