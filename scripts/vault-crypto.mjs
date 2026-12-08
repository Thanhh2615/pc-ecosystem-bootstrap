#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  decryptBuffer,
  packEncryptedDirectory,
  unpackEncryptedDirectory
} from './lib/crypto-core.mjs';

const B64_START = '__PCEV_B64_START__:';
const B64_END = ':__PCEV_B64_END__';

export function normalizeStdinPassphrase(raw) {
  return String(raw ?? '').replace(/^\uFEFF/, '').replace(/\r?\n$/, '');
}

export function extractFramedPassphrase(rawStdout) {
  const text = String(rawStdout ?? '');
  const startMarkerIdx = text.lastIndexOf(B64_START);
  if (startMarkerIdx === -1) {
    throw new Error('Interactive passphrase reader returned malformed output (missing frame markers)');
  }
  const payloadStart = startMarkerIdx + B64_START.length;
  const endMarkerIdx = text.indexOf(B64_END, payloadStart);
  if (endMarkerIdx === -1) {
    throw new Error('Interactive passphrase reader returned malformed output (missing frame markers)');
  }
  const b64 = text.slice(payloadStart, endMarkerIdx).replace(/\s+/g, '');
  if (!b64 || b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) {
    throw new Error('Interactive passphrase reader returned malformed Base64 payload');
  }
  return Buffer.from(b64, 'base64').toString('utf8').replace(/^\uFEFF/, '');
}

function readPassphraseInteractive(confirmPrompt = false) {
  const promptLabel = confirmPrompt
    ? 'Enter Vault Passphrase (min 12 chars, hidden): '
    : 'Enter Vault Passphrase (hidden): ';
  const psScript = `
    $utf8 = New-Object System.Text.UTF8Encoding($false);
    [Console]::Error.Write('${promptLabel}');
    $p1 = Read-Host -AsSecureString;
    $b1 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($p1);
    $b2 = [IntPtr]::Zero;
    $bytes = $null;
    try {
      $s1 = [Runtime.InteropServices.Marshal]::PtrToStringUni($b1);
      ${confirmPrompt ? `
        [Console]::Error.Write('Confirm Vault Passphrase: ');
        $p2 = Read-Host -AsSecureString;
        $b2 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($p2);
        $s2 = [Runtime.InteropServices.Marshal]::PtrToStringUni($b2);
        if ($s1 -cne $s2) { Write-Error 'Passphrases do not match'; exit 3 }
      ` : ''}
      $bytes = $utf8.GetBytes($s1);
      $b64 = [Convert]::ToBase64String($bytes);
      $frame = $utf8.GetBytes('${B64_START}' + $b64 + '${B64_END}');
      $stdout = [Console]::OpenStandardOutput();
      $stdout.Write($frame, 0, $frame.Length);
      $stdout.Flush();
    } finally {
      if ($null -ne $bytes -and $bytes.Length -gt 0) { [Array]::Clear($bytes, 0, $bytes.Length) }
      [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b1);
      if ($b2 -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b2) }
    }
  `;

  const rawBuf = execFileSync('powershell', ['-NoProfile', '-Command', psScript], {
    stdio: ['inherit', 'pipe', 'inherit']
  });
  return extractFramedPassphrase(rawBuf.toString('utf8'));
}

function parseCliArgs(argv) {
  for (const arg of argv) {
    if (arg === '--password' || arg === '-p' || arg.startsWith('--password=')) {
      console.error('[vault-crypto] [SECURITY BLOCK] Passing passphrase via CLI flags (--password / -p) is strictly forbidden.');
      process.exit(2);
    }
  }
  const action = argv[0] || '';
  const opts = { action, input: '', output: '', passphraseStdin: false };
  for (let i = 1; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--in' && argv[i + 1]) opts.input = path.resolve(argv[++i]);
    else if (a === '--out' && argv[i + 1]) opts.output = path.resolve(argv[++i]);
    else if (a === '--passphrase-stdin') opts.passphraseStdin = true;
  }
  return opts;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (!['encrypt', 'decrypt', 'verify'].includes(opts.action) || !opts.input) {
    console.error('Usage: node scripts/vault-crypto.mjs <encrypt|decrypt|verify> --in <path> [--out <path>] [--passphrase-stdin]');
    process.exit(2);
  }

  const passphrase = opts.passphraseStdin
    ? normalizeStdinPassphrase(fs.readFileSync(0, 'utf8'))
    : readPassphraseInteractive(opts.action === 'encrypt');

  if (opts.action === 'encrypt') {
    if (!opts.output) throw new Error('--out <file.enc> is required for encrypt');
    const res = await packEncryptedDirectory(opts.input, opts.output, passphrase);
    console.log(JSON.stringify({ status: 'OK', action: 'encrypt', out: opts.output, ...res }, null, 2));
    return;
  }

  if (opts.action === 'decrypt') {
    if (!opts.output) throw new Error('--out <destDir> is required for decrypt');
    await unpackEncryptedDirectory(opts.input, opts.output, passphrase);
    console.log(JSON.stringify({ status: 'OK', action: 'decrypt', dest: opts.output }, null, 2));
    return;
  }

  const encBuf = fs.readFileSync(opts.input);
  const plain = decryptBuffer(encBuf, passphrase);
  const len = plain.length;
  plain.fill(0);
  console.log(JSON.stringify({ status: 'OK', action: 'verify', decryptedBytes: len }, null, 2));
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  main().catch((err) => {
    console.error(`[vault-crypto] [ERROR] ${err.code || 'ERR_VAULT'}: ${err.message}`);
    process.exit(1);
  });
}
