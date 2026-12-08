import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  encryptBuffer,
  decryptBuffer,
  packEncryptedDirectory,
  unpackEncryptedDirectory
} from '../scripts/lib/crypto-core.mjs';

const STRONG_PASS = 'Correct-Horse-Battery-Staple-2026!';

test('encryptBuffer and decryptBuffer round-trip with PCEV1 magic header', () => {
  const plain = Buffer.from('Top secret payload — Tiếng Việt có dấu 🚀', 'utf8');
  const encrypted = encryptBuffer(plain, STRONG_PASS);
  assert.equal(encrypted.subarray(0, 5).toString('ascii'), 'PCEV1');
  assert.ok(encrypted.length > plain.length + 60);
  const decrypted = decryptBuffer(encrypted, STRONG_PASS);
  assert.deepEqual(decrypted, plain);
});

test('rejects weak passphrases shorter than 12 characters', () => {
  assert.throws(
    () => encryptBuffer(Buffer.from('data'), 'short-pass'),
    (err) => err?.code === 'ERR_WEAK_PASSPHRASE'
  );
});

test('throws ERR_VAULT_AUTH_FAILED on wrong passphrase or 1-bit ciphertext tamper', () => {
  const encrypted = encryptBuffer(Buffer.from('sensitive sqlite bytes'), STRONG_PASS);
  assert.throws(
    () => decryptBuffer(encrypted, 'Wrong-Passphrase-Attempt-9999!'),
    (err) => err?.code === 'ERR_VAULT_AUTH_FAILED'
  );

  const tampered = Buffer.from(encrypted);
  tampered[tampered.length - 1] ^= 0x01;
  assert.throws(
    () => decryptBuffer(tampered, STRONG_PASS),
    (err) => err?.code === 'ERR_VAULT_AUTH_FAILED'
  );

  const badMagic = Buffer.from(encrypted);
  badMagic.write('XXXX0', 0, 'ascii');
  assert.throws(
    () => decryptBuffer(badMagic, STRONG_PASS),
    (err) => err?.code === 'ERR_VAULT_BAD_MAGIC'
  );
});

test('packEncryptedDirectory and unpackEncryptedDirectory protect destination on auth failure', async () => {
  const rootTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pceb-vault-test-'));
  const srcDir = path.join(rootTmp, 'src');
  const encFile = path.join(rootTmp, 'vault.tar.gz.enc');
  const badDest = path.join(rootTmp, 'bad-dest');
  const goodDest = path.join(rootTmp, 'good-dest');

  try {
    fs.mkdirSync(path.join(srcDir, 'nested'), { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'nested', 'tài-khoản.json'), '{"ok":true}', 'utf8');
    fs.writeFileSync(path.join(srcDir, 'mini.bin'), Buffer.from([0x53, 0x51, 0x4c, 0x69, 0x74, 0x65]));

    const meta = await packEncryptedDirectory(srcDir, encFile, STRONG_PASS);
    assert.equal(typeof meta.sha256, 'string');
    assert.equal(meta.sha256.length, 64);
    assert.ok(meta.sizeBytes > 65);

    fs.mkdirSync(badDest, { recursive: true });
    await assert.rejects(
      () => unpackEncryptedDirectory(encFile, badDest, 'Wrong-Passphrase-Attempt-0000!'),
      (err) => err?.code === 'ERR_VAULT_AUTH_FAILED'
    );
    assert.deepEqual(fs.readdirSync(badDest), []);

    await unpackEncryptedDirectory(encFile, goodDest, STRONG_PASS);
    assert.equal(fs.readFileSync(path.join(goodDest, 'nested', 'tài-khoản.json'), 'utf8'), '{"ok":true}');
    assert.deepEqual(fs.readFileSync(path.join(goodDest, 'mini.bin')), Buffer.from([0x53, 0x51, 0x4c, 0x69, 0x74, 0x65]));
  } finally {
    fs.rmSync(rootTmp, { recursive: true, force: true });
  }
});

test('vault-crypto CLI forbids --password / -p command-line arguments', () => {
  const cli = path.resolve(import.meta.dirname, '..', 'scripts', 'vault-crypto.mjs');
  const res = spawnSync(process.execPath, [cli, 'encrypt', '--in', 'a', '--out', 'b', '--password', STRONG_PASS], {
    encoding: 'utf8'
  });
  assert.equal(res.status, 2);
});

test('vault-crypto --passphrase-stdin strips PS 5.1 UTF-8 BOM and preserves trailing spaces & Unicode', () => {
  const cli = path.resolve(import.meta.dirname, '..', 'scripts', 'vault-crypto.mjs');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pceb-bom-test-'));
  try {
    const srcDir = path.join(tmpDir, 'src');
    const encBom = path.join(tmpDir, 'ps-bom.enc');
    const encUni = path.join(tmpDir, 'uni-bom.enc');
    const encSpace = path.join(tmpDir, 'space.enc');
    fs.mkdirSync(srcDir, { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'payload.txt'), 'vault-ok', 'utf8');

    const asciiPass = 'AbcDef-123456!@#';
    const psCmd = `$pass = '${asciiPass}'; $pass | & node "${cli}" encrypt --in "${srcDir}" --out "${encBom}" --passphrase-stdin`;
    const psRes = spawnSync('powershell', ['-NoProfile', '-Command', psCmd], { encoding: 'utf8' });
    assert.equal(psRes.status, 0, `PS encrypt failed: ${psRes.stderr}`);

    const cleanVerify = spawnSync(process.execPath, [cli, 'verify', '--in', encBom, '--passphrase-stdin'], {
      input: asciiPass + '\n',
      encoding: 'utf8'
    });
    assert.equal(cleanVerify.status, 0, `Expected clean passphrase to verify PS BOM-encrypted vault: ${cleanVerify.stderr}`);

    const uniPass = 'M\u1eadtKh\u1ea9u-2026!@#';
    const encUniRes = spawnSync(process.execPath, [cli, 'encrypt', '--in', srcDir, '--out', encUni, '--passphrase-stdin'], {
      input: '\uFEFF' + uniPass + '\r\n',
      encoding: 'utf8'
    });
    assert.equal(encUniRes.status, 0, `BOM Unicode encrypt failed: ${encUniRes.stderr}`);
    const decUni = decryptBuffer(fs.readFileSync(encUni), uniPass);
    assert.ok(decUni.length > 0);

    const spacePass = 'Trailing-Space-Pass-2026! ';
    const encSpaceRes = spawnSync(process.execPath, [cli, 'encrypt', '--in', srcDir, '--out', encSpace, '--passphrase-stdin'], {
      input: spacePass + '\r\n',
      encoding: 'utf8'
    });
    assert.equal(encSpaceRes.status, 0, `Space encrypt failed: ${encSpaceRes.stderr}`);
    const decSpace = decryptBuffer(fs.readFileSync(encSpace), spacePass);
    assert.ok(decSpace.length > 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('PowerShell 5.1 with UTF8Encoding($false) pipes Vietnamese and special-character passphrases cleanly', () => {
  const cli = path.resolve(import.meta.dirname, '..', 'scripts', 'vault-crypto.mjs');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pceb-ps-uni-'));
  try {
    const srcDir = path.join(tmpDir, 'src');
    const encUni = path.join(tmpDir, 'uni.enc');
    const encSpec = path.join(tmpDir, 'spec.enc');
    fs.mkdirSync(srcDir, { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'a.txt'), 'ok', 'utf8');

    const uniPass = 'M\u1eadtKh\u1ea9u-Ti\u1ebfngVi\u1ec7t-2026!@#';
    const psUni = `
      $u = New-Object System.Text.UTF8Encoding($false)
      [Console]::InputEncoding = $u
      [Console]::OutputEncoding = $u
      $OutputEncoding = $u
      $p = "M$([char]0x1EAD)tKh$([char]0x1EA9)u-Ti$([char]0x1EBF)ngVi$([char]0x1EC7)t-2026!@#"
      $p | & node "${cli}" encrypt --in "${srcDir}" --out "${encUni}" --passphrase-stdin
    `;
    const rUni = spawnSync('powershell', ['-NoProfile', '-Command', psUni], { encoding: 'utf8' });
    assert.equal(rUni.status, 0, `PS Unicode encrypt failed: ${rUni.stderr}`);
    assert.ok(decryptBuffer(fs.readFileSync(encUni), uniPass).length > 0);

    const specPass = 'Pa$s"w\'o`r\\d;123! ';
    const psSpec = `
      $u = New-Object System.Text.UTF8Encoding($false)
      [Console]::InputEncoding = $u
      [Console]::OutputEncoding = $u
      $OutputEncoding = $u
      $p = 'Pa$s"w''o\`r\\d;123! '
      $p | & node "${cli}" encrypt --in "${srcDir}" --out "${encSpec}" --passphrase-stdin
    `;
    const rSpec = spawnSync('powershell', ['-NoProfile', '-Command', psSpec], { encoding: 'utf8' });
    assert.equal(rSpec.status, 0, `PS special-char encrypt failed: ${rSpec.stderr}`);
    assert.ok(decryptBuffer(fs.readFileSync(encSpec), specPass).length > 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('extractFramedPassphrase strips prompt/BOM noise and preserves exact UTF-8, spaces, and >100-char strings', async () => {
  const mod = await import('../scripts/vault-crypto.mjs');
  assert.equal(typeof mod.extractFramedPassphrase, 'function', 'vault-crypto.mjs must export extractFramedPassphrase');
  assert.equal(typeof mod.normalizeStdinPassphrase, 'function', 'vault-crypto.mjs must export normalizeStdinPassphrase');

  const cases = [
    'Simple-ASCII-2026!',
    'M\u1eadtKh\u1ea9u-Ti\u1ebfngVi\u1ec7t-2026!@#',
    '  leading-and-trailing-spaces-2026!  ',
    'LongKey-' + 'X'.repeat(110) + '-End!'
  ];
  for (const pass of cases) {
    const b64 = Buffer.from(pass, 'utf8').toString('base64');
    const noisy = `Enter Vault Passphrase (hidden): ********\r\n\uFEFF__PCEV_B64_START__:${b64}:__PCEV_B64_END__\r\n`;
    assert.equal(mod.extractFramedPassphrase(noisy), pass);
  }
  assert.throws(() => mod.extractFramedPassphrase('no-markers-here'), /malformed|marker/i);
  assert.equal(mod.normalizeStdinPassphrase('\uFEFF  keep-spaces-2026!  \r\n'), '  keep-spaces-2026!  ');
});

test('export-source-pc.ps1 and doctor-verify.ps1 avoid BOM encodings and verify archives after encryption', () => {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const exportPs1 = fs.readFileSync(path.join(repoRoot, 'scripts', 'export-source-pc.ps1'), 'utf8');
  const doctorPs1 = fs.readFileSync(path.join(repoRoot, 'scripts', 'doctor-verify.ps1'), 'utf8');

  assert.equal(/\[Console\]::OutputEncoding\s*=\s*\[(?:System\.)?Text\.Encoding\]::UTF8/i.test(exportPs1), false, 'export-source-pc.ps1 must use UTF8Encoding($false)');
  assert.equal(/\[Console\]::OutputEncoding\s*=\s*\[(?:System\.)?Text\.Encoding\]::UTF8/i.test(doctorPs1), false, 'doctor-verify.ps1 must use UTF8Encoding($false)');
  assert.equal(exportPs1.includes('[Console]::InputEncoding = $Utf8NoBom'), true);
  assert.equal(exportPs1.includes('[Console]::OutputEncoding = $Utf8NoBom'), true);
  assert.equal(exportPs1.includes('$OutputEncoding = $Utf8NoBom'), true);
  assert.equal(exportPs1.includes('"verify"'), true, 'export-source-pc.ps1 must run post-encrypt verify');
});
