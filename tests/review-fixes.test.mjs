import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

test('scan-secrets --staged catches non-ASCII Vietnamese staged filenames (core.quotepath=false)', () => {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'pceb-quotepath-'));
  try {
    execFileSync('git', ['-C', tmpRepo, 'init', '-b', 'main'], { stdio: 'pipe' });
    const secretEnvPath = path.join(tmpRepo, 'tài-khoản.env');
    fs.writeFileSync(secretEnvPath, 'DUMMY=1\n', 'utf8');
    execFileSync('git', ['-C', tmpRepo, 'add', 'tài-khoản.env'], { stdio: 'pipe' });

    const scanner = path.join(REPO_ROOT, 'scripts', 'scan-secrets.mjs');
    const res = spawnSync(process.execPath, [scanner, '--staged', '--dir', tmpRepo], { encoding: 'utf8' });
    assert.equal(res.status, 1, 'Expected scan-secrets --staged to block tài-khoản.env');
    assert.equal(res.stderr.includes('FORBIDDEN_EXT'), true);
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test('provision-mcps.mjs provisions all 8 presets (including codex.toml and orca.json) safely with $ in paths', () => {
  const script = path.join(REPO_ROOT, 'scripts', 'provision-mcps.mjs');
  assert.equal(fs.existsSync(script), true, 'Missing scripts/provision-mcps.mjs');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pceb-mcp-prov-'));
  try {
    const userHome = path.join(tmpRoot, 'Users', 'Thành$Dev');
    const dataRoot = path.join(tmpRoot, 'Workstation');
    const presetDir = path.join(dataRoot, 'electron-project', 'agent-skills', 'MCPs', 'tool-presets');
    fs.mkdirSync(presetDir, { recursive: true });

    for (const jsonName of ['antigravity.json', 'omp.json', 'pi.json', 'opencode.json', 'omo.json', 'copilot.json', 'orca.json']) {
      fs.writeFileSync(
        path.join(presetDir, jsonName),
        JSON.stringify({
          mcpServers: {
            rea: { command: 'C:\\Users\\OldUser\\.agents\\tools\\rea\\node.exe', args: ['D:/hermes/tool.js'] }
          }
        }),
        'utf8'
      );
    }
    fs.writeFileSync(
      path.join(presetDir, 'codex.toml'),
      '[mcp_servers.rea]\ncommand = "C:/Users/OldUser/.agents/tools/rea/node.exe"\ncwd = "D:\\\\electron-project"\n',
      'utf8'
    );

    const profilePath = path.join(tmpRoot, 'machine-profile.json');
    fs.writeFileSync(
      profilePath,
      JSON.stringify({
        userHome,
        localAppData: path.join(userHome, 'AppData', 'Local'),
        roamingAppData: path.join(userHome, 'AppData', 'Roaming'),
        dataRoot
      }),
      'utf8'
    );

    execFileSync(process.execPath, [script, '--profile', profilePath], { encoding: 'utf8' });

    const agyOut = JSON.parse(fs.readFileSync(path.join(userHome, '.gemini', 'config', 'mcp_config.json'), 'utf8'));
    assert.equal(agyOut.mcpServers.rea.command.includes('Thành$Dev'), true);
    assert.equal(agyOut.mcpServers.rea.args[0].includes('Workstation/hermes/tool.js'), true);

    const orcaOut = JSON.parse(fs.readFileSync(path.join(userHome, '.orca', 'mcp.json'), 'utf8'));
    assert.equal(orcaOut.mcpServers.rea.command.includes('Thành$Dev'), true);

    const codexToml = fs.readFileSync(path.join(userHome, '.codex', 'mcp-presets.toml'), 'utf8');
    assert.equal(codexToml.includes('Thành$Dev'), true);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('filter-pm2-apps.mjs filters existing vs missing PM2 scripts cleanly under ESM', () => {
  const script = path.join(REPO_ROOT, 'scripts', 'filter-pm2-apps.mjs');
  assert.equal(fs.existsSync(script), true, 'Missing scripts/filter-pm2-apps.mjs');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pceb-pm2-filter-'));
  try {
    const existingScript = path.join(tmpDir, 'ready.js');
    fs.writeFileSync(existingScript, 'console.log(1);\n', 'utf8');
    const ecoFile = path.join(tmpDir, 'ecosystem.config.cjs');
    fs.writeFileSync(
      ecoFile,
      `module.exports = { apps: [
        { name: 'ready-app', script: ${JSON.stringify(existingScript)} },
        { name: 'missing-app', script: ${JSON.stringify(path.join(tmpDir, 'nope.exe'))} }
      ] };`,
      'utf8'
    );
    const out = execFileSync(process.execPath, [script, ecoFile], { encoding: 'utf8' }).trim();
    assert.equal(out, 'ready-app');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('vault-spec.json and git-repositories.json cover claude2api/Zcode2Api DBs, all 13 fcc binaries, hermes plugins, and 9 OMP research repos', () => {
  const vaultSpec = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'manifests/vault-spec.json'), 'utf8'));
  const secretIds = vaultSpec.secretsVault.items.map((i) => i.id);
  assert.equal(secretIds.includes('claude2api-state'), true, 'Missing claude2api-state in secretsVault');
  assert.equal(secretIds.includes('zcode2api-state'), true, 'Missing zcode2api-state in secretsVault');
  assert.equal(secretIds.includes('unified2api-state'), true, 'Missing unified2api-state in secretsVault');
  const u2aItem = vaultSpec.secretsVault.items.find((i) => i.id === 'unified2api-state');
  const u2aSlims = (u2aItem?.sqliteSlimBackups || []).map((s) => s.file);
  assert.equal(u2aSlims.includes('data/claude/app.db'), true, 'Missing unified2api claude/app.db slim backup');
  assert.equal(u2aSlims.includes('data/gemini/gemini.db'), true, 'Missing unified2api gemini/gemini.db slim backup');
  assert.equal(u2aSlims.includes('data/chatgpt/chatgpt.db'), true, 'Missing unified2api chatgpt/chatgpt.db slim backup');
  const claudeSlim = (u2aItem?.sqliteSlimBackups || []).find((s) => s.file === 'data/claude/app.db');
  assert.equal((claudeSlim?.pruneTables || []).includes('api_logs'), true, 'unified2api claude/app.db must prune api_logs');

  const binRels = vaultSpec.portableAssets.binaries.map((b) => b.archiveRel);
  const fccExes = binRels.filter((r) => /^bin\/fcc-.*\.exe$/.test(r));
  assert.equal(fccExes.length, 14, `Expected all 14 fcc-*.exe binaries, got ${fccExes.length}`);
  assert.equal(binRels.includes('bin/fcc-update.cmd'), true, 'Missing fcc-update.cmd');
  assert.equal(binRels.includes('gateways/unified2api.exe'), true, 'Missing gateways/unified2api.exe');

  const extraDirs = (vaultSpec.portableAssets.extraDirectories || []).map((d) => d.name);
  assert.equal(extraDirs.includes('hermes-desktop-plugins'), true, 'Missing hermes-desktop-plugins in portableAssets');

  const gitRepos = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'manifests/git-repositories.json'), 'utf8'));
  assert.equal((gitRepos.ompResearchRepos || []).length, 9, 'Expected 9 OMP research repos');
});

test('doctor-verify.ps1 outputs strictly PASS/WARN/FAIL and all SKILL.md files pass UTF-8 & order checks', () => {
  const doctorScript = path.join(REPO_ROOT, 'scripts', 'doctor-verify.ps1');
  const rawDoctor = execFileSync(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', doctorScript, '-ReadOnly', '-Json'],
    { encoding: 'utf8', timeout: 60000 }
  );
  const report = JSON.parse(rawDoctor);
  for (const key of Object.keys(report.layers)) {
    assert.equal(
      ['PASS', 'WARN', 'FAIL'].includes(report.layers[key].status),
      true,
      `Invalid layer status "${report.layers[key].status}" in ${key}`
    );
  }

  const skillsDir = path.join(REPO_ROOT, '.agents', 'skills');
  for (const folder of fs.readdirSync(skillsDir)) {
    const content = fs.readFileSync(path.join(skillsDir, folder, 'SKILL.md'), 'utf8');
    const getContentLines = content.split(/\r?\n/).filter((l) => /\bGet-Content\b/.test(l));
    for (const line of getContentLines) {
      assert.equal(/-Encoding\s+UTF8/i.test(line), true, `Missing -Encoding UTF8 in ${folder}: ${line.trim()}`);
    }
    assert.equal(content.includes('createRequire(import.meta.url)'), false, `Forbidden eval import.meta.url in ${folder}`);
  }

  const skill01 = fs.readFileSync(path.join(skillsDir, '01-preflight-and-machine-map', 'SKILL.md'), 'utf8');
  assert.equal(skill01.includes('"custom"'), true, 'Skill 01 must support "custom" installProfile');

  const skill07 = fs.readFileSync(path.join(skillsDir, '07-vault-and-local-projects', 'SKILL.md'), 'utf8');
  const copyClaudeIdx = skill07.indexOf('claude2api.exe');
  const copyU2AIdx = skill07.indexOf('unified2api.exe');
  const finallyRemoveIdx = skill07.indexOf('Remove-Item -LiteralPath $unpackRoot');
  assert.ok(copyClaudeIdx > 0 && copyClaudeIdx < finallyRemoveIdx, 'claude2api.exe must be copied BEFORE $unpackRoot is deleted');
  assert.ok(copyU2AIdx > 0 && copyU2AIdx < finallyRemoveIdx, 'unified2api.exe must be copied BEFORE $unpackRoot is deleted');

  const doctorPs1 = fs.readFileSync(doctorScript, 'utf8');
  assert.equal(/"go"\s*,\s*"gopls"/.test(doctorPs1), true, 'doctor-verify.ps1 Layer 1 must check go and gopls');
  assert.equal(doctorPs1.includes('"grep"'), true, 'doctor-verify.ps1 Layer 2 must check grep');

  const skill02 = fs.readFileSync(path.join(skillsDir, '02-core-runtimes-toolchains', 'SKILL.md'), 'utf8');
  assert.equal(skill02.includes('https://go.dev/dl/?mode=json'), true, 'Skill 02 must include non-admin Go ZIP fallback');
  assert.equal(skill02.includes('SHA256'), true, 'Skill 02 Go fallback must verify SHA256');
  assert.equal(skill02.includes('"gopls"') && skill02.includes('"grep"'), true, 'Skill 02 Verification must check gopls and grep');

  const skill04 = fs.readFileSync(path.join(skillsDir, '04-ai-harnesses-and-clis', 'SKILL.md'), 'utf8');
  assert.equal(skill04.includes('$globals.go'), true, 'Skill 04 must install Go global tools (gopls)');

  assert.equal(skill07.includes('[IO.Directory]::Delete($legacyCockpit, $false)'), true, 'Skill 07 must safely unlink legacy .antigravity_cockpit junction');
  assert.equal(skill07.includes('New-Item -ItemType Junction -Path "$($prof.userHome)\\.antigravity_cockpit"'), false, 'Skill 07 must never create .antigravity_cockpit junction');
  assert.equal(doctorPs1.includes('cockpit-legacy-junction-absent'), true, 'doctor-verify.ps1 must check cockpit-legacy-junction-absent');
  const layer4Checks = report.layers.layer4?.checks || [];
  const legacyCheck = layer4Checks.find((c) => c.name === 'cockpit-legacy-junction-absent');
  assert.ok(
    legacyCheck && ['PASS', 'WARN'].includes(legacyCheck.status),
    `Expected cockpit-legacy-junction-absent PASS or WARN on host probe, got ${JSON.stringify(legacyCheck)}`
  );
});

test('doctor-verify.ps1 warns when legacy .antigravity_cockpit junction points alongside real .cockpit_tools', () => {
  const doctorScript = path.join(REPO_ROOT, 'scripts', 'doctor-verify.ps1');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pceb-cockpit-junc-'));
  try {
    const fakeHome = path.join(tmpDir, 'UserHome');
    const cockpitDir = path.join(fakeHome, '.cockpit_tools');
    const legacyLink = path.join(fakeHome, '.antigravity_cockpit');
    fs.mkdirSync(cockpitDir, { recursive: true });
    fs.symlinkSync(cockpitDir, legacyLink, 'junction');
    const profilePath = path.join(tmpDir, 'profile.json');
    fs.writeFileSync(
      profilePath,
      JSON.stringify({
        userHome: fakeHome,
        localAppData: path.join(fakeHome, 'AppData', 'Local'),
        roamingAppData: path.join(fakeHome, 'AppData', 'Roaming'),
        dataRoot: tmpDir
      }),
      'utf8'
    );

    const warnJson = execFileSync(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', doctorScript, '-ProfilePath', profilePath, '-ReadOnly', '-Json'],
      { encoding: 'utf8', timeout: 60000 }
    );
    const warnReport = JSON.parse(warnJson);
    const warnEntry = (warnReport.layers.layer4?.checks || []).find((c) => c.name === 'cockpit-legacy-junction-absent');
    assert.ok(warnEntry && warnEntry.status === 'WARN', `Expected WARN with legacy junction, got ${JSON.stringify(warnEntry)}`);

    fs.rmSync(legacyLink, { recursive: false });
    const passJson = execFileSync(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', doctorScript, '-ProfilePath', profilePath, '-ReadOnly', '-Json'],
      { encoding: 'utf8', timeout: 60000 }
    );
    const passReport = JSON.parse(passJson);
    const passEntry = (passReport.layers.layer4?.checks || []).find((c) => c.name === 'cockpit-legacy-junction-absent');
    assert.ok(passEntry && passEntry.status === 'PASS', `Expected PASS after junction removal, got ${JSON.stringify(passEntry)}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
