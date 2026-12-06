import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildTemplateVars, renderTemplateString } from '../scripts/lib/template-engine.mjs';

const sampleProfile = {
  userHome: 'C:\\Users\\Thành Đặng',
  localAppData: 'C:\\Users\\Thành Đặng\\AppData\\Local',
  roamingAppData: 'C:\\Users\\Thành Đặng\\AppData\\Roaming',
  dataRoot: 'D:\\',
  dataRootMode: 'physical-drive',
  installProfile: 'full',
  gitUserName: 'thanhthanh2615',
  gitUserEmail: 'user@example.com',
  internalGitlabHost: 'git.example.internal',
  vaultRepo: 'Thanhh2615/pc-ecosystem-vault'
};

test('renders .json templates with _JSON escaped backslashes and validates JSON output', () => {
  const vars = buildTemplateVars(sampleProfile);
  const tmpl = `{
    "command": "C:\\\\Python314\\\\python.exe \\"{{USER_HOME_JSON}}\\\\.gemini\\\\config\\\\hooks\\\\rehydrate.py\\"",
    "hermes": "{{DATA_ROOT_JSON}}\\\\hermes"
  }`;
  const out = renderTemplateString(tmpl, vars, '.json');
  const parsed = JSON.parse(out);
  assert.equal(
    parsed.command,
    'C:\\Python314\\python.exe "C:\\Users\\Thành Đặng\\.gemini\\config\\hooks\\rehydrate.py"'
  );
  assert.equal(parsed.hermes, 'D:\\hermes');
});

test('preserves Vietnamese UTF-8 NFC and quoted paths with spaces in PowerShell wrappers', () => {
  const vars = buildTemplateVars(sampleProfile);
  const tmpl = '& "{{USER_HOME}}\\.local\\bin\\pi-coder.ps1" --cwd "{{DATA_ROOT_POSIX}}/electron-project"';
  const out = renderTemplateString(tmpl, vars, '.ps1');
  assert.equal(out.normalize('NFC'), out);
  assert.equal(out, '& "C:\\Users\\Thành Đặng\\.local\\bin\\pi-coder.ps1" --cwd "D:/electron-project"');
});

test('normalizes trailing slashes when target machine has no D: drive and remaps to C:\\Workstation', () => {
  const singleDriveProfile = {
    ...sampleProfile,
    dataRoot: 'C:\\Workstation\\',
    dataRootMode: 'directory-remap'
  };
  const vars = buildTemplateVars(singleDriveProfile);
  assert.equal(vars.DATA_ROOT, 'C:\\Workstation');
  assert.equal(vars.DATA_ROOT_POSIX, 'C:/Workstation');
  assert.equal(vars.DATA_ROOT_JSON, 'C:\\\\Workstation');
  const out = renderTemplateString('{{DATA_ROOT}}\\hermes\\bin', vars, '.txt');
  assert.equal(out, 'C:\\Workstation\\hermes\\bin');
});

test('throws ERR_UNRESOLVED_TEMPLATE_VAR when unknown placeholder remains', () => {
  const vars = buildTemplateVars(sampleProfile);
  assert.throws(
    () => renderTemplateString('path={{MISSING_VAR}}/bin', vars, '.txt'),
    (err) => err?.code === 'ERR_UNRESOLVED_TEMPLATE_VAR'
  );
});

test('state-tracker CLI initializes phases 01..08, updates status, and persists across runs', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pceb-state-test-'));
  const stateFile = path.join(tmpDir, 'state.json');
  const cli = path.resolve('D:/electron-project/pc-ecosystem-bootstrap/scripts/state-tracker.mjs');
  try {
    execFileSync(process.execPath, [cli, '--state-file', stateFile, 'init'], { encoding: 'utf8' });
    execFileSync(process.execPath, [cli, '--state-file', stateFile, 'set', '01', 'PASS', 'Mapped D: drive'], {
      encoding: 'utf8'
    });
    const raw = execFileSync(process.execPath, [cli, '--state-file', stateFile, 'get'], { encoding: 'utf8' });
    const state = JSON.parse(raw);
    assert.equal(state.phases['01'].status, 'PASS');
    assert.equal(state.phases['02'].status, 'PENDING');
    assert.equal(state.nextPendingPhase, '02');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
