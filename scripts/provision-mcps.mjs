#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  let profile = path.resolve('.local-state/machine-profile.json');
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--profile' && argv[i + 1]) {
      profile = path.resolve(argv[++i]);
    }
  }
  return { profile };
}

function rewritePresetContent(rawText, userHome, dataRoot) {
  const homePosix = userHome.replace(/\\/g, '/');
  const homeJson = userHome.replace(/\\/g, '\\\\');
  const dataPosix = dataRoot.replace(/\\/g, '/').replace(/\/+$/, '');
  const dataJson = dataRoot.replace(/\\/g, '\\\\').replace(/\\+$/, '');

  return rawText
    .replace(/C:\\\\Users\\\\[^"\\]+/gi, () => homeJson)
    .replace(/C:\/Users\/[^"/]+/gi, () => homePosix)
    .replace(/\bD:\\\\/gi, () => `${dataJson}\\\\`)
    .replace(/\bD:\//gi, () => `${dataPosix}/`);
}

function writeWithBackup(destPath, content) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  if (fs.existsSync(destPath)) {
    fs.copyFileSync(destPath, `${destPath}.bak`);
  }
  fs.writeFileSync(destPath, content, 'utf8');
}

function main() {
  const { profile } = parseArgs(process.argv.slice(2));
  const prof = JSON.parse(fs.readFileSync(profile, 'utf8'));
  const userHome = String(prof.userHome || '').replace(/[\\/]+$/, '');
  const dataRoot = String(prof.dataRoot || 'D:').replace(/[\\/]+$/, '');
  const presetDir = path.join(dataRoot, 'electron-project', 'agent-skills', 'MCPs', 'tool-presets');

  if (!fs.existsSync(presetDir)) {
    console.error(`[provision-mcps] Preset directory not found: ${presetDir}`);
    process.exit(1);
  }

  const jsonTargets = [
    ['antigravity.json', path.join(userHome, '.gemini', 'config', 'mcp_config.json')],
    ['omp.json', path.join(userHome, '.omp', 'agent', 'mcp.json')],
    ['pi.json', path.join(userHome, '.pi', 'agent', 'mcp.json')],
    ['opencode.json', path.join(userHome, '.config', 'opencode', 'mcp.json')],
    ['omo.json', path.join(userHome, '.omo', 'agent', 'mcp.json')],
    ['copilot.json', path.join(userHome, '.copilot', 'mcp-config.json')],
    ['orca.json', path.join(userHome, '.orca', 'mcp.json')]
  ];

  let count = 0;
  for (const [srcName, destPath] of jsonTargets) {
    const srcPath = path.join(presetDir, srcName);
    if (!fs.existsSync(srcPath)) continue;
    const rewritten = rewritePresetContent(fs.readFileSync(srcPath, 'utf8'), userHome, dataRoot);
    JSON.parse(rewritten);
    writeWithBackup(destPath, rewritten);
    count += 1;
  }

  const codexSrc = path.join(presetDir, 'codex.toml');
  if (fs.existsSync(codexSrc)) {
    const rewrittenToml = rewritePresetContent(fs.readFileSync(codexSrc, 'utf8'), userHome, dataRoot);
    if (!rewrittenToml.includes('[')) {
      throw new Error('Invalid TOML structure in codex.toml preset');
    }
    writeWithBackup(path.join(userHome, '.codex', 'mcp-presets.toml'), rewrittenToml);
    count += 1;
  }

  console.log(`[provision-mcps] Provisioned ${count} MCP preset configuration(s).`);
}

main();
