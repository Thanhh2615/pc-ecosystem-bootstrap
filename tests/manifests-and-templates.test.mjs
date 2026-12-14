import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildTemplateVars, renderFileWithBackup } from '../scripts/lib/template-engine.mjs';
import { scanDirectory } from '../scripts/lib/secret-rules.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

const REQUIRED_MANIFESTS = [
  'winget-packages.json',
  'manual-installers.json',
  'global-packages.json',
  'ide-extensions.json',
  'git-repositories.json',
  'path-and-junctions.json',
  'vault-spec.json'
];

test('all 7 manifest JSON files exist, parse cleanly, and include required ecosystem entries', () => {
  for (const name of REQUIRED_MANIFESTS) {
    const full = path.join(REPO_ROOT, 'manifests', name);
    assert.equal(fs.existsSync(full), true, `Missing manifest: ${name}`);
    JSON.parse(fs.readFileSync(full, 'utf8'));
  }

  const winget = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'manifests/winget-packages.json'), 'utf8'));
  const ids = winget.packages.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, 'Duplicate winget package IDs detected');
  for (const mustHave of [
    'Git.Git',
    'Microsoft.PowerShell',
    'OpenJS.NodeJS.LTS',
    'Docker.DockerDesktop',
    'Kubernetes.kubectl',
    'Helm.Helm',
    'derailed.k9s',
    'Mirantis.Lens',
    'Google.Antigravity',
    'Google.AntigravityIDE',
    'StablyAI.Orca',
    'Microsoft.PowerToys',
    'voidtools.Everything',
    'Google.PlatformTools'
  ]) {
    assert.equal(ids.includes(mustHave), true, `Missing required winget ID: ${mustHave}`);
  }

  const globals = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'manifests/global-packages.json'), 'utf8'));
  assert.equal(globals.bun.some((p) => p.startsWith('@oh-my-pi/pi-coding-agent')), true);
  assert.equal(globals.npm.some((p) => p.startsWith('@earendil-works/pi-coding-agent')), true);
  assert.equal(globals.npm.some((p) => p.startsWith('omniroute')), true);
  assert.equal(globals.npm.some((p) => p.startsWith('9router')), true);
  assert.equal(globals.uvTools.includes('serena-agent'), true);
  assert.equal(Array.isArray(globals.go) && globals.go.includes('golang.org/x/tools/gopls@latest'), true);

  const repos = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'manifests/git-repositories.json'), 'utf8'));
  const allRepoNames = repos.repositories.map((r) => r.name);
  assert.equal(allRepoNames.includes('agent-skills'), true);
  assert.equal(allRepoNames.includes('unified2api'), true);
  assert.equal(allRepoNames.includes('hermes-agent'), true);
  assert.equal(allRepoNames.includes('craft-anything'), true);
  assert.equal(allRepoNames.includes('rea'), true);

  const junctions = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'manifests/path-and-junctions.json'), 'utf8'));
  const junctionNames = junctions.junctions.map((j) => j.name);
  assert.equal(junctionNames.includes('hermes-appdata-junction'), true);
  assert.equal(junctionNames.includes('hindsight-pg0-junction'), true);
  assert.equal(junctionNames.includes('cockpit-antigravity-junction'), false, 'cockpit-antigravity-junction must stay removed (breaks MSI updates under EnforceRedirectionTrust)');
  assert.equal(junctions.userPathEntries.includes('{{LOCALAPPDATA}}\\Programs\\Go\\bin'), true);
  assert.equal(junctions.userPathEntries.includes('{{USER_HOME}}\\go\\bin'), true);
  assert.equal(junctions.userPathEntries.includes('C:\\Program Files\\Git\\usr\\bin'), true);
  assert.equal(junctions.userPathEntries[junctions.userPathEntries.length - 1], 'C:\\Program Files\\Git\\usr\\bin');

  const vaultSpec = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'manifests/vault-spec.json'), 'utf8'));
  assert.equal(vaultSpec.portableAssets.localProjects.length, 7);
});

test('all templates render cleanly for both physical D: drive and single-drive C:\\Workstation profiles', () => {
  const profiles = [
    {
      userHome: 'C:\\Users\\Thành Đặng',
      dataRoot: 'D:',
      dataRootMode: 'physical-drive',
      gitUserName: 'thanhthanh2615',
      gitUserEmail: 'dev@example.com',
      internalGitlabHost: 'git.internal.example',
      vaultRepo: 'Thanhh2615/pc-ecosystem-vault'
    },
    {
      userHome: 'C:\\Users\\LaptopUser',
      dataRoot: 'C:\\Workstation',
      dataRootMode: 'directory-remap',
      gitUserName: 'thanhthanh2615',
      gitUserEmail: 'dev@example.com',
      internalGitlabHost: 'git.internal.example',
      vaultRepo: 'Thanhh2615/pc-ecosystem-vault'
    }
  ];

  const tmplRoot = path.join(REPO_ROOT, 'templates');
  assert.equal(fs.existsSync(tmplRoot), true, 'Missing templates directory');

  function collectFiles(dir) {
    const out = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) out.push(...collectFiles(full));
      else if (e.isFile()) out.push(full);
    }
    return out;
  }

  const allTemplateFiles = collectFiles(tmplRoot);
  assert.ok(allTemplateFiles.length >= 10, 'Expected at least 10 template files');

  for (const profile of profiles) {
    const outTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pceb-tmpl-render-'));
    try {
      const vars = buildTemplateVars(profile);
      for (const srcFile of allTemplateFiles) {
        const rel = path.relative(tmplRoot, srcFile);
        const destFile = path.join(outTmp, rel);
        renderFileWithBackup(srcFile, destFile, vars, { backup: false });
      }

      const pm2Rendered = fs.readFileSync(path.join(outTmp, 'pm2', 'ecosystem.config.cjs'), 'utf8');
      for (const procName of [
        'omniroute-local',
        '9router',
        'opencode2api-local',
        'zen-proxy',
        'claude2api',
        'zcode2api-local',
        'kiloproxy-local',
        'free-claude-code',
        'hindsight-local',
        'cockpit-port-sync',
        'pm2-services-updater',
        'hanami-web-guardian',
        'Unified2API'
      ]) {
        assert.equal(pm2Rendered.includes(procName), true, `Missing PM2 process in ecosystem template: ${procName}`);
      }
    } finally {
      fs.rmSync(outTmp, { recursive: true, force: true });
    }
  }

  assert.deepEqual(scanDirectory(REPO_ROOT), []);
});
