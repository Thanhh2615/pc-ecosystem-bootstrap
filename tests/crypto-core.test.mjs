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
  const cli = path.resolve('D:/electron-project/pc-ecosystem-bootstrap/scripts/vault-crypto.mjs');
  const res = spawnSync(process.execPath, [cli, 'encrypt', '--in', 'a', '--out', 'b', '--password', STRONG_PASS], {
    encoding: 'utf8'
  });
  assert.equal(res.status, 2);
});
