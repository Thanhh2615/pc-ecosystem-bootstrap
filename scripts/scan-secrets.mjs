#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { scanFilePath, scanBuffer, scanDirectory } from './lib/secret-rules.mjs';

function parseArgs(argv) {
  const opts = { staged: false, dir: process.cwd() };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--staged') opts.staged = true;
    else if (argv[i] === '--dir' && argv[i + 1]) {
      opts.dir = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return opts;
}

function scanStagedFiles(repoDir) {
  const raw = execFileSync(
    'git',
    ['-C', repoDir, '-c', 'core.quotepath=false', 'diff', '--cached', '--name-only', '--diff-filter=ACMR'],
    { encoding: 'utf8' }
  );
  const files = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const findings = [];

  for (const rel of files) {
    const pathHit = scanFilePath(rel);
    if (pathHit) {
      findings.push({ file: rel, ruleId: pathHit.ruleId, line: 0, snippet: pathHit.message });
      continue;
    }
    const full = path.join(repoDir, rel);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      findings.push(...scanBuffer(fs.readFileSync(full), rel));
    }
  }
  return findings;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const findings = opts.staged ? scanStagedFiles(opts.dir) : scanDirectory(opts.dir);

  if (findings.length === 0) {
    console.log(`[scan-secrets] [OK] 0 violations (${opts.staged ? 'staged' : opts.dir})`);
    process.exit(0);
  }

  console.error(`[scan-secrets] [BLOCKED] Found ${findings.length} zero-secret policy violation(s):`);
  for (const hit of findings) {
    console.error(`  - ${hit.file}:${hit.line} [${hit.ruleId}] ${hit.snippet}`);
  }
  process.exit(1);
}

main();
