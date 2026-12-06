#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { buildTemplateVars, renderFileWithBackup } from './lib/template-engine.mjs';

function parseArgs(argv) {
  const opts = { profile: '', src: '', dest: '', dryRun: false, backup: true };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--profile' && argv[i + 1]) opts.profile = path.resolve(argv[++i]);
    else if (arg === '--src' && argv[i + 1]) opts.src = path.resolve(argv[++i]);
    else if (arg === '--dest' && argv[i + 1]) opts.dest = path.resolve(argv[++i]);
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--no-backup') opts.backup = false;
  }
  return opts;
}

function renderRecursive(srcPath, destPath, vars, opts) {
  const stat = fs.statSync(srcPath);
  if (stat.isFile()) {
    return [renderFileWithBackup(srcPath, destPath, vars, opts)];
  }
  const outputs = [];
  for (const entry of fs.readdirSync(srcPath, { withFileTypes: true })) {
    const childSrc = path.join(srcPath, entry.name);
    const childDestName = entry.isFile() ? entry.name.replace(/\.tmpl$/i, '') : entry.name;
    const childDest = path.join(destPath, childDestName);
    if (entry.isDirectory()) {
      outputs.push(...renderRecursive(childSrc, childDest, vars, opts));
    } else if (entry.isFile()) {
      outputs.push(renderFileWithBackup(childSrc, childDest, vars, opts));
    }
  }
  return outputs;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.profile || !opts.src || !opts.dest) {
    console.error('Usage: node scripts/render-templates.mjs --profile <file> --src <file|dir> --dest <file|dir> [--dry-run]');
    process.exit(2);
  }
  const profile = JSON.parse(fs.readFileSync(opts.profile, 'utf8'));
  const vars = buildTemplateVars(profile);
  const results = renderRecursive(opts.src, opts.dest, vars, opts);
  console.log(`[render-templates] Processed ${results.length} file(s) (dryRun=${opts.dryRun})`);
}

main();
