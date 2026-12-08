import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

function resolvePythonExe() {
  for (const cand of ['python', 'python3', 'C:\\Python314\\python.exe', 'C:\\Python313\\python.exe', 'C:\\Python312\\python.exe']) {
    const res = spawnSync(cand, ['--version'], { encoding: 'utf8' });
    if (res.status === 0) return cand;
  }
  throw new Error('Python executable is required to run sqlite-slim-backup tests');
}

test('sqlite-slim-backup.py performs live WAL-safe backup, prunes only target log tables, preserves schema/indexes, and supports plain WAL backup', () => {
  const scriptPath = path.join(REPO_ROOT, 'scripts', 'sqlite-slim-backup.py');
  assert.equal(fs.existsSync(scriptPath), true, 'Missing scripts/sqlite-slim-backup.py');

  const pythonExe = resolvePythonExe();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pceb-sqlite-slim-'));
  try {
    const srcDb = path.join(tmpDir, 'source.sqlite');
    const destSlim = path.join(tmpDir, 'out-slim', 'storage.sqlite');
    const destFull = path.join(tmpDir, 'out-full', 'storage-full.sqlite');

    const driverPy = `
import json, os, sqlite3, subprocess, sys

src_db, dest_slim, dest_full, script_path = sys.argv[1:5]
conn = sqlite3.connect(src_db)
conn.execute("PRAGMA journal_mode=WAL;")
conn.execute("PRAGMA wal_autocheckpoint=0;")
conn.execute("CREATE TABLE provider_connections (id INTEGER PRIMARY KEY, name TEXT NOT NULL);")
conn.execute("CREATE TABLE call_logs (id INTEGER PRIMARY KEY, payload TEXT NOT NULL);")
conn.execute("CREATE TABLE key_value (namespace TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL);")
conn.execute("CREATE INDEX idx_call_logs_payload ON call_logs(payload);")
conn.execute("INSERT INTO provider_connections (name) VALUES ('initial-conn');")
conn.execute("INSERT INTO call_logs (payload) VALUES ('initial-log');")
conn.execute("INSERT INTO key_value VALUES ('gemini_thought_signatures', 'sig1', 'heavy-cache');")
conn.execute("INSERT INTO key_value VALUES ('customModels', 'm1', 'keep-model');")
conn.commit()
conn.execute("PRAGMA wal_checkpoint(TRUNCATE);")

# Now write new committed transactions that stay uncheckpointed in -wal while conn remains open
conn.execute("PRAGMA wal_autocheckpoint=0;")
conn.execute("INSERT INTO provider_connections (name) VALUES ('wal-only-conn-2');")
conn.execute("INSERT INTO call_logs (payload) VALUES ('wal-only-log-2'), ('wal-only-log-3');")
conn.execute("INSERT INTO key_value VALUES ('gemini_thought_signatures', 'sig2', 'wal-cache');")
conn.commit()

wal_size = os.path.getsize(src_db + "-wal")
assert wal_size > 0, f"Expected non-empty WAL file, got {wal_size}"

# 1. Slim backup with prune-table + prune-kv + nonexistent table check
r1 = subprocess.run(
    [
        sys.executable, script_path, "--src", src_db, "--dest", dest_slim,
        "--prune-table", "call_logs",
        "--prune-table", "nonexistent_table_xyz",
        "--prune-kv", "key_value:namespace:gemini_thought_signatures",
        "--prune-kv", "key_value:missing_col:x",
        "--json"
    ],
    capture_output=True, text=True
)
assert r1.returncode == 0, f"Slim backup failed: {r1.stderr}\\n{r1.stdout}"
assert not os.path.exists(dest_slim + "-wal"), "Slim destination must not leave -wal sidecar"

# 2. Plain WAL-safe hot backup without pruning
r2 = subprocess.run(
    [sys.executable, script_path, "--src", src_db, "--dest", dest_full, "--json"],
    capture_output=True, text=True
)
assert r2.returncode == 0, f"Full WAL backup failed: {r2.stderr}\\n{r2.stdout}"
conn.close()

# Verify slim DB contents, KV pruning, schema & index preservation
c_slim = sqlite3.connect(dest_slim)
assert c_slim.execute("PRAGMA integrity_check;").fetchone()[0] == "ok"
conns = [r[0] for r in c_slim.execute("SELECT name FROM provider_connections ORDER BY id").fetchall()]
assert conns == ["initial-conn", "wal-only-conn-2"], f"Missing WAL provider_connections: {conns}"
log_count = c_slim.execute("SELECT COUNT(*) FROM call_logs").fetchone()[0]
assert log_count == 0, f"Expected call_logs pruned to 0, got {log_count}"
sig_count = c_slim.execute("SELECT COUNT(*) FROM key_value WHERE namespace='gemini_thought_signatures'").fetchone()[0]
assert sig_count == 0, f"Expected gemini_thought_signatures pruned to 0, got {sig_count}"
kept_kv = c_slim.execute("SELECT key, value FROM key_value WHERE namespace='customModels'").fetchall()
assert kept_kv == [("m1", "keep-model")], f"customModels must be preserved, got {kept_kv}"
tbl_exists = c_slim.execute("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='call_logs'").fetchone()[0]
idx_exists = c_slim.execute("SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name='idx_call_logs_payload'").fetchone()[0]
assert tbl_exists == 1, "Pruned table definition must stay intact"
assert idx_exists == 1, "Index on pruned table must stay intact"
c_slim.close()

# Verify full WAL backup kept call_logs + WAL rows
c_full = sqlite3.connect(dest_full)
assert c_full.execute("PRAGMA integrity_check;").fetchone()[0] == "ok"
full_logs = [r[0] for r in c_full.execute("SELECT payload FROM call_logs ORDER BY id").fetchall()]
assert full_logs == ["initial-log", "wal-only-log-2", "wal-only-log-3"], f"Plain backup missed WAL rows: {full_logs}"
c_full.close()
print(json.dumps({"ok": True, "walSize": wal_size}))
`;

    const res = spawnSync(pythonExe, ['-c', driverPy, srcDb, destSlim, destFull, scriptPath], { encoding: 'utf8' });
    assert.equal(res.status, 0, `Python driver failed:\nSTDOUT: ${res.stdout}\nSTDERR: ${res.stderr}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('dpapi-oscrypt.ps1 exports 32-byte OSCrypt master key cleanly and rewraps Local State without BOM before zero-wiping key', () => {
  const scriptPath = path.join(REPO_ROOT, 'scripts', 'dpapi-oscrypt.ps1');
  assert.equal(fs.existsSync(scriptPath), true, 'Missing scripts/dpapi-oscrypt.ps1');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pceb-dpapi-'));
  try {
    const srcDir = path.join(tmpDir, 'src-anca');
    const stageDir = path.join(tmpDir, 'stage-anca');
    const targetDir = path.join(tmpDir, 'target-anca');
    fs.mkdirSync(srcDir, { recursive: true });
    fs.mkdirSync(stageDir, { recursive: true });
    fs.mkdirSync(targetDir, { recursive: true });

    const originalKey = crypto.randomBytes(32);
    const keyHex = originalKey.toString('hex');
    const keyB64 = originalKey.toString('base64');
    const srcLocalState = path.join(srcDir, 'Local State');

    // Create authentic DPAPI-wrapped Chromium Local State in temp dir
    const setupPs = `
Add-Type -AssemblyName System.Security
$raw = [Convert]::FromBase64String('${keyB64}')
$enc = [System.Security.Cryptography.ProtectedData]::Protect($raw, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
$prefix = [Text.Encoding]::ASCII.GetBytes('DPAPI')
$combined = New-Object byte[] ($prefix.Length + $enc.Length)
[Buffer]::BlockCopy($prefix, 0, $combined, 0, $prefix.Length)
[Buffer]::BlockCopy($enc, 0, $combined, $prefix.Length, $enc.Length)
$obj = [ordered]@{
  os_crypt = [ordered]@{ encrypted_key = [Convert]::ToBase64String($combined) }
  other = [ordered]@{ keep = $true }
}
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[IO.File]::WriteAllText('${srcLocalState.replace(/'/g, "''")}', ($obj | ConvertTo-Json -Depth 5 -Compress), $utf8NoBom)
`;
    execFileSync('powershell', ['-NoProfile', '-Command', setupPs], { encoding: 'utf8' });

    const portableKeyOut = path.join(stageDir, '.portable-oscrypt-key.bin');
    const exportRes = spawnSync(
      'powershell',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        scriptPath,
        '-Action',
        'Export',
        '-LocalStatePath',
        srcLocalState,
        '-PortableKeyOut',
        portableKeyOut
      ],
      { encoding: 'utf8' }
    );
    assert.equal(exportRes.status, 0, `Export failed:\n${exportRes.stderr}\n${exportRes.stdout}`);

    const exportLogs = `${exportRes.stdout}\n${exportRes.stderr}`;
    assert.equal(exportLogs.includes(keyB64), false, 'Export logs must NEVER leak base64 key');
    assert.equal(exportLogs.toLowerCase().includes(keyHex), false, 'Export logs must NEVER leak hex key');

    const exportedBytes = fs.readFileSync(portableKeyOut);
    assert.equal(exportedBytes.length, 32, 'Exported portable key must be exactly 32 bytes');
    assert.equal(exportedBytes.equals(originalKey), true, 'Exported 32-byte key mismatch');

    // Prepare corrupted target Local State + portable key for Rewrap
    const targetLocalState = path.join(targetDir, 'Local State');
    const corruptedState = JSON.parse(fs.readFileSync(srcLocalState, 'utf8'));
    corruptedState.os_crypt.encrypted_key = 'CORRUPT';
    fs.writeFileSync(targetLocalState, JSON.stringify(corruptedState), 'utf8');
    const targetKeyFile = path.join(targetDir, '.portable-oscrypt-key.bin');
    fs.copyFileSync(portableKeyOut, targetKeyFile);

    const rewrapRes = spawnSync(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-Action', 'Rewrap', '-AppDataDir', targetDir],
      { encoding: 'utf8' }
    );
    assert.equal(rewrapRes.status, 0, `Rewrap failed:\n${rewrapRes.stderr}\n${rewrapRes.stdout}`);
    assert.equal(fs.existsSync(targetKeyFile), false, 'Portable OSCrypt key file must be wiped and deleted after Rewrap');

    const rawBytes = fs.readFileSync(targetLocalState);
    assert.equal(rawBytes[0], 0x7b, 'Rewrapped Local State must NOT have UTF-8 BOM (expected leading 0x7b "{")');
    const parsedTarget = JSON.parse(rawBytes.toString('utf8'));
    assert.equal(parsedTarget.other?.keep, true, 'Rewrap must preserve unrelated Local State keys');

    // Unwrap new Local State via DPAPI and confirm exact 32-byte match
    const verifyPs = `
Add-Type -AssemblyName System.Security
$ls = Get-Content -LiteralPath '${targetLocalState.replace(/'/g, "''")}' -Raw -Encoding UTF8 | ConvertFrom-Json
$blob = [Convert]::FromBase64String($ls.os_crypt.encrypted_key)
if ([Text.Encoding]::ASCII.GetString($blob, 0, 5) -cne 'DPAPI') { throw 'Missing DPAPI prefix' }
$cipher = New-Object byte[] ($blob.Length - 5)
[Buffer]::BlockCopy($blob, 5, $cipher, 0, $cipher.Length)
$plain = [System.Security.Cryptography.ProtectedData]::Unprotect($cipher, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
Write-Output ([Convert]::ToBase64String($plain))
`;
    const unwrappedB64 = execFileSync('powershell', ['-NoProfile', '-Command', verifyPs], { encoding: 'utf8' }).trim();
    assert.equal(Buffer.from(unwrappedB64, 'base64').equals(originalKey), true, 'Rewrapped DPAPI key failed to round-trip original 32 bytes');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('vault-spec.json, Skill 07, and doctor-verify.ps1 satisfy complete Cockpit/OmniRoute/Codex/Gemini/Anca contract', () => {
  const vaultSpec = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'manifests', 'vault-spec.json'), 'utf8'));
  const itemsById = new Map(vaultSpec.secretsVault.items.map((item) => [item.id, item]));

  const cockpit = itemsById.get('cockpit-tools-core');
  assert.ok(cockpit, 'Missing cockpit-tools-core');
  for (const mustInc of [
    'accounts.json',
    'codex_accounts.json',
    'trae_accounts.json',
    'github_copilot_accounts.json',
    'current_account.json',
    'codex_local_access.json',
    'codex_model_providers.json',
    'codex_instances.json',
    'codex_reset_automation.json',
    'codex_reset_rules.json',
    'instances.json',
    'server.json',
    'ui_preferences.json',
    'user_memory.json',
    'secure-account-storage.key',
    'codex_remote_services',
    'instances'
  ]) {
    assert.equal(cockpit.include.includes(mustInc), true, `cockpit-tools-core missing ${mustInc}`);
  }
  const latestPatterns = (cockpit.latestFiles || []).map((lf) => lf.pattern);
  assert.equal(latestPatterns.includes('cockpit_auto_backup_full_*.zip'), true, 'Missing latest backup zip rule');
  assert.equal(latestPatterns.includes('cockpit_auto_backup_full_*.json'), true, 'Missing latest backup json rule');

  const omni = itemsById.get('omniroute-state');
  assert.ok(omni, 'Missing omniroute-state');
  for (const mustInc of ['.env', 'backup-schedule.json', 'runtime-services.config.cjs', 'cli-token-salt.json']) {
    assert.equal(omni.include.includes(mustInc), true, `omniroute-state missing ${mustInc}`);
  }
  const omniSlim = (omni.sqliteSlimBackups || []).find((s) => s.file === 'storage.sqlite');
  assert.ok(omniSlim, 'omniroute-state must define sqliteSlimBackups for storage.sqlite');
  for (const mustPrune of ['quota_snapshots', 'usage_history', 'call_logs', 'proxy_logs']) {
    assert.equal(omniSlim.pruneTables.includes(mustPrune), true, `omniroute-state should prune ${mustPrune}`);
  }
  for (const mustKeep of ['provider_connections', 'combos', 'compression_combos', 'api_keys', 'key_value', 'jobs']) {
    assert.equal(omniSlim.pruneTables.includes(mustKeep), false, `omniroute-state MUST NEVER prune ${mustKeep}`);
  }
  assert.equal(
    (omniSlim.pruneKv || []).some((kv) => kv.table === 'key_value' && kv.column === 'namespace' && kv.value === 'gemini_thought_signatures'),
    true,
    'omniroute-state must prune gemini_thought_signatures from key_value'
  );
  for (const droppedHistory of ['checkin_history.sqlite', 'switch_history.sqlite', 'wakeup_history.sqlite', 'codex_reset_journal.sqlite']) {
    assert.equal(cockpit.include.includes(droppedHistory), false, `cockpit-tools-core should drop pure history DB ${droppedHistory}`);
  }

  const nineRouter = itemsById.get('9router-state');
  assert.ok(nineRouter, 'Missing 9router-state');
  for (const mustInc of ['jwt-secret', 'machine-id', 'auth', 'model-catalog.json', 'headroom']) {
    assert.equal(nineRouter.include.includes(mustInc), true, `9router-state missing ${mustInc}`);
  }
  const nrSlim = (nineRouter.sqliteSlimBackups || []).find((s) => s.file === 'db/data.sqlite');
  assert.ok(nrSlim, '9router-state must define sqliteSlimBackups for db/data.sqlite');
  for (const t of ['usageHistory', 'usageDaily', 'requestDetails']) {
    assert.equal(nrSlim.pruneTables.includes(t), true, `9router-state should prune ${t}`);
  }
  assert.equal(
    (nrSlim.pruneKv || []).some((kv) => kv.table === 'kv' && kv.column === 'scope' && kv.value === 'gemini_thought_signatures'),
    true,
    '9router-state must prune gemini_thought_signatures from kv'
  );

  const anca = itemsById.get('anca-state');
  assert.ok(anca, 'Missing anca-state');
  assert.equal(anca.source, '{{APPDATA}}\\anca');
  assert.equal(anca.archiveRel, 'appdata/anca');
  assert.equal(anca.skipLockedFiles, true);
  for (const mustInc of ['database.sqlite', 'vault', 'ai', 'integrations', 'omo-hybrid', 'backups', 'browser-sessions.enc', 'Local State', 'Preferences', 'Partitions']) {
    assert.equal(anca.include.includes(mustInc), true, `anca-state missing include: ${mustInc}`);
  }
  for (const mustEx of ['Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'CacheStorage', 'Service Worker', '*.bak-*']) {
    assert.equal(anca.exclude.includes(mustEx), true, `anca-state missing exclude: ${mustEx}`);
  }

  const dpapiExports = vaultSpec.secretsVault.dpapiOscryptExports || [];
  const ancaDpapi = dpapiExports.find((d) => d.targetAppDataRel === 'anca');
  assert.ok(ancaDpapi, 'Missing dpapiOscryptExports entry for anca');
  assert.equal(ancaDpapi.sourceLocalState, '{{APPDATA}}\\anca\\Local State');
  assert.equal(ancaDpapi.archiveRelKey, 'appdata/anca/.portable-oscrypt-key.bin');

  const codex = itemsById.get('codex-configs');
  assert.ok(codex, 'Missing codex-configs');
  for (const mustInc of ['auth.json', '.cockpit_codex_auth.json', '.cockpit_api_takeover.json', 'critical.config.toml', 'cockpit-model-catalog.json', 'omniroute-worker-models.json']) {
    assert.equal(codex.include.includes(mustInc), true, `codex-configs missing ${mustInc}`);
  }

  const gemini = itemsById.get('gemini-auth');
  assert.ok(gemini, 'Missing gemini-auth');
  for (const mustInc of ['oauth_creds.json', 'google_accounts.json', 'projects.json', 'config/config.json']) {
    assert.equal(gemini.include.includes(mustInc), true, `gemini-auth missing ${mustInc}`);
  }

  const skill07 = fs.readFileSync(path.join(REPO_ROOT, '.agents', 'skills', '07-vault-and-local-projects', 'SKILL.md'), 'utf8');
  assert.equal(skill07.includes('dpapi-oscrypt.ps1'), true, 'Skill 07 must invoke scripts/dpapi-oscrypt.ps1');
  assert.equal(skill07.includes('-Action Rewrap'), true, 'Skill 07 must run -Action Rewrap');
  assert.equal(skill07.includes('anca\\database.sqlite'), true, 'Skill 07 verification must check anca\\database.sqlite');
  assert.ok(skill07.split(/\r?\n/).length < 300, 'Skill 07 must remain under 300 lines');

  const doctorPs1 = fs.readFileSync(path.join(REPO_ROOT, 'scripts', 'doctor-verify.ps1'), 'utf8');
  assert.equal(doctorPs1.includes('anca-state'), true, 'doctor-verify.ps1 must check anca-state in Layer 6');
  assert.equal(doctorPs1.includes('$AppDataRoaming\\anca\\database.sqlite'), true);
});
