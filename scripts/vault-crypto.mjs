#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  decryptBuffer,
  packEncryptedDirectory,
  unpackEncryptedDirectory
} from './lib/crypto-core.mjs';

function readPassphraseInteractive(confirmPrompt = false) {
  const psScript = confirmPrompt
    ? `
      $p1 = Read-Host -Prompt 'Enter Vault Passphrase (min 12 chars, hidden)' -AsSecureString;
      $p2 = Read-Host -Prompt 'Confirm Vault Passphrase' -AsSecureString;
      $b1 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($p1);
      $b2 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($p2);
      try {
        $s1 = [Runtime.InteropServices.Marshal]::PtrToStringUni($b1);
        $s2 = [Runtime.InteropServices.Marshal]::PtrToStringUni($b2);
        if ($s1 -cne $s2) { Write-Error 'Passphrases do not match'; exit 3 }
        [Console]::OutputEncoding = [Text.Encoding]::UTF8;
        Write-Output $s1
      } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b1);
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b2);
      }
    `
    : `
      $p1 = Read-Host -Prompt 'Enter Vault Passphrase (hidden)' -AsSecureString;
      $b1 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($p1);
      try {
        [Console]::OutputEncoding = [Text.Encoding]::UTF8;
        Write-Output ([Runtime.InteropServices.Marshal]::PtrToStringUni($b1))
      } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b1);
      }
    `;

  return execFileSync('powershell', ['-NoProfile', '-Command', psScript], {
    stdio: ['inherit', 'pipe', 'inherit'],
    encoding: 'utf8'
  }).replace(/\r?\n$/, '');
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
    ? fs.readFileSync(0, 'utf8').replace(/\r?\n$/, '')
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

main().catch((err) => {
  console.error(`[vault-crypto] [ERROR] ${err.code || 'ERR_VAULT'}: ${err.message}`);
  process.exit(1);
});
