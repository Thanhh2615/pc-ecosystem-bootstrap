import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scanFilePath, scanBuffer, scanDirectory } from '../scripts/lib/secret-rules.mjs';

test('blocks forbidden extensions (.sqlite, .env, .enc) while allowing .env.example', () => {
  assert.equal(scanFilePath('configs/.env')?.ruleId, 'FORBIDDEN_EXT');
  assert.equal(scanFilePath('configs/.env.production')?.ruleId, 'FORBIDDEN_EXT');
  assert.equal(scanFilePath('db/storage.sqlite')?.ruleId, 'FORBIDDEN_EXT');
  assert.equal(scanFilePath('vault/secrets.enc')?.ruleId, 'FORBIDDEN_EXT');
  assert.equal(scanFilePath('templates/.env.example'), null);
});

test('detects API keys, GitHub PATs, JWTs, private IPv4, internal host, and hardcoded user path', () => {
  const jwtHeader = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9';
  const jwtPayload = 'eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IlRlc3QifQ';
  const jwtSig = 'SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
  const sample = [
    'OPENAI_KEY=sk-' + 'aBcDeFgHiJkLmNoPqRsTuVwXyZ123456',
    'GH=ghp_' + '1234567890abcdefghijklmnopqrstuvwx',
    'GOOGLE=AIza' + 'SyDaGmWKa4JsXZ-HjGw7ISLn_3namBGewQe',
    'TOKEN=' + jwtHeader + '.' + jwtPayload + '.' + jwtSig,
    'HOST=http://192.168.' + '1.138/repo.git',
    'GITLAB=http://gitlab' + '.local/team/app',
    'PATH=C:\\Users\\' + 'Vitech\\.gemini'
  ].join('\n');

  const hits = scanBuffer(Buffer.from(sample, 'utf8'), 'manifests/sample.json');
  const rules = new Set(hits.map((h) => h.ruleId));
  assert.deepEqual(
    rules,
    new Set([
      'SECRET_TOKEN',
      'GITHUB_TOKEN',
      'GOOGLE_API_KEY',
      'JWT_TOKEN',
      'PRIVATE_IPV4',
      'INTERNAL_HOST',
      'HARDCODED_USER_PATH'
    ])
  );
  // Ensure snippet redacts sensitive content
  for (const hit of hits) {
    assert.equal(hit.snippet.includes('aBcDeFgHiJkLmNoPqRsTuVwXyZ123456'), false);
  }
});

test('decodes UTF-16LE BOM buffers so PowerShell 5.1 exports cannot bypass regex', () => {
  const utf16Content = '\uFEFFpath = "C:\\Users\\' + 'Vitech\\.cockpit_tools"';
  const buf = Buffer.from(utf16Content, 'utf16le');
  const hits = scanBuffer(buf, 'templates/ps-out.txt');
  assert.equal(hits.some((h) => h.ruleId === 'HARDCODED_USER_PATH'), true);
});

test('allows sanitized templates with {{USER_HOME}}, {{DATA_ROOT}}, and <PLACEHOLDER>', () => {
  const clean = '{"cmd": "{{USER_HOME_JSON}}\\\\.agents\\\\tools", "auth": "<AUTH_HEADER_PLACEHOLDER>"}';
  assert.deepEqual(scanBuffer(Buffer.from(clean, 'utf8'), 'templates/mcp.json.tmpl'), []);
});

test('scanDirectory traverses subdirectories while skipping .git and .local-state', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pceb-scan-test-'));
  try {
    fs.mkdirSync(path.join(tmpDir, '.git'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, '.local-state'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'manifests'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, '.local-state', 'machine.json'), 'C:\\Users\\' + 'Vitech');
    fs.writeFileSync(path.join(tmpDir, 'manifests', 'bad.txt'), 'ip=10.0.' + '0.15');
    fs.writeFileSync(path.join(tmpDir, 'manifests', 'good.json'), '{"ok": true}');

    const findings = scanDirectory(tmpDir);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].ruleId, 'PRIVATE_IPV4');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
