#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

function main() {
  const cfgArg = process.argv[2];
  if (!cfgArg) {
    console.error('Usage: node scripts/filter-pm2-apps.mjs <ecosystem.config.cjs>');
    process.exit(2);
  }
  const resolved = path.resolve(cfgArg);
  const requireFromCfg = createRequire(pathToFileURL(resolved).href);
  const cfg = requireFromCfg(resolved);
  const apps = Array.isArray(cfg?.apps) ? cfg.apps : [];

  const ready = [];
  const missing = [];
  for (const app of apps) {
    if (app?.script && fs.existsSync(app.script)) {
      ready.push(app.name);
    } else if (app?.name) {
      missing.push(app.name);
    }
  }

  if (missing.length > 0) {
    console.error(`[filter-pm2-apps] Skipping missing script(s): ${missing.join(', ')}`);
  }
  process.stdout.write(`${ready.join(',')}\n`);
}

main();
