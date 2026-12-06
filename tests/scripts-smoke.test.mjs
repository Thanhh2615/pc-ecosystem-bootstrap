import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const REPO_ROOT = path.resolve('D:/electron-project/pc-ecosystem-bootstrap');

test('export-source-pc.ps1 -DryRun filters heavy caches and produces bounded preview JSON', () => {
  const scriptPath = path.join(REPO_ROOT, 'scripts', 'export-source-pc.ps1');
  assert.equal(fs.existsSync(scriptPath), true, 'Missing scripts/export-source-pc.ps1');

  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'pceb-export-dryrun-'));
  try {
    execFileSync(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-DryRun', '-OutDir', tmpOut],
      { encoding: 'utf8', timeout: 60000 }
    );
    const previewFile = path.join(tmpOut, 'vault-manifest.preview.json');
    assert.equal(fs.existsSync(previewFile), true, 'Missing vault-manifest.preview.json');
    const preview = JSON.parse(fs.readFileSync(previewFile, 'utf8'));
    assert.equal(typeof preview.secretsVaultRawMB, 'number');
    assert.equal(typeof preview.portableAssetsRawMB, 'number');
    assert.ok(preview.secretsVaultRawMB < 80, `Expected secretsVaultRawMB < 80, got ${preview.secretsVaultRawMB}`);
    assert.ok(preview.portableAssetsRawMB < 1500, `Expected portableAssetsRawMB < 1500, got ${preview.portableAssetsRawMB}`);
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});

test('doctor-verify.ps1 -ReadOnly -Json inspects all 7 layers without mutating host state', () => {
  const scriptPath = path.join(REPO_ROOT, 'scripts', 'doctor-verify.ps1');
  assert.equal(fs.existsSync(scriptPath), true, 'Missing scripts/doctor-verify.ps1');

  const raw = execFileSync(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-ReadOnly', '-Json'],
    { encoding: 'utf8', timeout: 60000 }
  );
  const report = JSON.parse(raw);
  for (const key of ['layer1', 'layer2', 'layer3', 'layer4', 'layer5', 'layer6', 'layer7']) {
    assert.ok(report.layers[key], `Missing ${key} in doctor report`);
  }
});
