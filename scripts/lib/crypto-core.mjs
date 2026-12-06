import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const MAGIC = Buffer.from('PCEV1', 'ascii');
const SALT_LEN = 32;
const IV_LEN = 12;
const TAG_LEN = 16;
const HEADER_LEN = MAGIC.length + SALT_LEN + IV_LEN + TAG_LEN; // 65 bytes
const MIN_PASSPHRASE_LEN = 12;

const SCRYPT_PARAMS = {
  N: 65536,
  r: 8,
  p: 1,
  maxmem: 134217728
};

function deriveVaultKey(passphrase, salt) {
  const normalized = String(passphrase ?? '').normalize('NFKC');
  if (normalized.length < MIN_PASSPHRASE_LEN) {
    const err = new Error(`Vault passphrase must be at least ${MIN_PASSPHRASE_LEN} characters`);
    err.code = 'ERR_WEAK_PASSPHRASE';
    throw err;
  }
  return crypto.scryptSync(normalized, salt, 32, SCRYPT_PARAMS);
}

export function encryptBuffer(plainBuf, passphrase) {
  if (!Buffer.isBuffer(plainBuf)) {
    throw new TypeError('plainBuf must be a Buffer');
  }
  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const key = deriveVaultKey(passphrase, salt);

  const aad = Buffer.concat([MAGIC, salt, iv]);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(plainBuf), cipher.final()]);
  const authTag = cipher.getAuthTag();
  key.fill(0);

  return Buffer.concat([MAGIC, salt, iv, authTag, ciphertext]);
}

export function decryptBuffer(encBuf, passphrase) {
  if (!Buffer.isBuffer(encBuf) || encBuf.length < HEADER_LEN) {
    const err = new Error('Invalid or truncated PCEV1 vault archive');
    err.code = 'ERR_VAULT_BAD_MAGIC';
    throw err;
  }
  if (!encBuf.subarray(0, MAGIC.length).equals(MAGIC)) {
    const err = new Error('Unrecognized vault magic header (expected PCEV1)');
    err.code = 'ERR_VAULT_BAD_MAGIC';
    throw err;
  }

  const salt = encBuf.subarray(MAGIC.length, MAGIC.length + SALT_LEN);
  const iv = encBuf.subarray(MAGIC.length + SALT_LEN, MAGIC.length + SALT_LEN + IV_LEN);
  const authTag = encBuf.subarray(MAGIC.length + SALT_LEN + IV_LEN, HEADER_LEN);
  const ciphertext = encBuf.subarray(HEADER_LEN);

  const key = deriveVaultKey(passphrase, salt);
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.concat([MAGIC, salt, iv]));
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    const err = new Error('Vault authentication failed (wrong passphrase or corrupted archive)');
    err.code = 'ERR_VAULT_AUTH_FAILED';
    throw err;
  } finally {
    key.fill(0);
  }
}

function resolveSystemTar() {
  const sysTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  return fs.existsSync(sysTar) ? sysTar : 'tar';
}

export async function packEncryptedDirectory(srcDir, outEncFile, passphrase) {
  const resolvedSrc = path.resolve(srcDir);
  if (!fs.existsSync(resolvedSrc) || !fs.statSync(resolvedSrc).isDirectory()) {
    throw new Error(`Source directory not found: ${resolvedSrc}`);
  }

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcev1-pack-'));
  const tarGzPath = path.join(stageDir, 'payload.tar.gz');
  try {
    execFileSync(resolveSystemTar(), ['-czf', tarGzPath, '-C', resolvedSrc, '.'], { stdio: 'pipe' });
    const plainTarGz = fs.readFileSync(tarGzPath);
    const encrypted = encryptBuffer(plainTarGz, passphrase);
    plainTarGz.fill(0);

    fs.mkdirSync(path.dirname(path.resolve(outEncFile)), { recursive: true });
    fs.writeFileSync(outEncFile, encrypted);
    const sha256 = crypto.createHash('sha256').update(encrypted).digest('hex');
    return { sha256, sizeBytes: encrypted.length };
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

export async function unpackEncryptedDirectory(encFile, destDir, passphrase) {
  const resolvedEnc = path.resolve(encFile);
  if (!fs.existsSync(resolvedEnc)) {
    throw new Error(`Encrypted vault file not found: ${resolvedEnc}`);
  }

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcev1-unpack-'));
  const tarGzPath = path.join(stageDir, 'verified.tar.gz');
  try {
    const encBuf = fs.readFileSync(resolvedEnc);
    // Authenticate & decrypt completely in memory/staging BEFORE touching destDir
    const plainTarGz = decryptBuffer(encBuf, passphrase);
    fs.writeFileSync(tarGzPath, plainTarGz);
    plainTarGz.fill(0);

    const resolvedDest = path.resolve(destDir);
    fs.mkdirSync(resolvedDest, { recursive: true });
    execFileSync(resolveSystemTar(), ['-xzf', tarGzPath, '-C', resolvedDest], { stdio: 'pipe' });
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}
