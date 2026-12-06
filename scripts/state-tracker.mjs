#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const PHASE_DEFINITIONS = [
  ['01', '01-preflight-and-machine-map'],
  ['02', '02-core-runtimes-toolchains'],
  ['03', '03-desktop-apps-and-ides'],
  ['04', '04-ai-harnesses-and-clis'],
  ['05', '05-rules-skills-plugins-hooks'],
  ['06', '06-mcp-servers-provisioning'],
  ['07', '07-vault-and-local-projects'],
  ['08', '08-gateways-pm2-and-verify']
];

const VALID_STATUSES = new Set(['PENDING', 'IN_PROGRESS', 'PASS', 'WARN', 'FAIL', 'SKIPPED']);

function computeNextPending(phases) {
  for (const [id] of PHASE_DEFINITIONS) {
    const st = phases[id]?.status || 'PENDING';
    if (st !== 'PASS' && st !== 'SKIPPED') return id;
  }
  return null;
}

function createInitialState() {
  const now = new Date().toISOString();
  const phases = {};
  for (const [id, skill] of PHASE_DEFINITIONS) {
    phases[id] = { skill, status: 'PENDING', updatedAt: now, note: '' };
  }
  return { version: 1, createdAt: now, updatedAt: now, nextPendingPhase: '01', phases };
}

function loadOrInit(stateFile) {
  if (fs.existsSync(stateFile)) {
    return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  }
  return createInitialState();
}

function saveState(stateFile, state) {
  state.updatedAt = new Date().toISOString();
  state.nextPendingPhase = computeNextPending(state.phases);
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

function main() {
  const args = process.argv.slice(2);
  let stateFile = path.resolve('.local-state/state.json');
  const rest = [];

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--state-file' && args[i + 1]) {
      stateFile = path.resolve(args[++i]);
    } else {
      rest.push(args[i]);
    }
  }

  const action = rest[0] || 'get';
  if (action === 'init') {
    const state = loadOrInit(stateFile);
    saveState(stateFile, state);
    console.log(JSON.stringify(state, null, 2));
    return;
  }
  if (action === 'get') {
    const state = loadOrInit(stateFile);
    console.log(JSON.stringify(state, null, 2));
    return;
  }
  if (action === 'set') {
    const [, phaseId, status, ...noteParts] = rest;
    if (!phaseId || !VALID_STATUSES.has(status)) {
      console.error('Usage: state-tracker.mjs [--state-file <path>] set <01..08> <PENDING|IN_PROGRESS|PASS|WARN|FAIL|SKIPPED> [note]');
      process.exit(2);
    }
    const state = loadOrInit(stateFile);
    if (!state.phases[phaseId]) {
      console.error(`Unknown phaseId: ${phaseId}`);
      process.exit(2);
    }
    state.phases[phaseId].status = status;
    state.phases[phaseId].updatedAt = new Date().toISOString();
    state.phases[phaseId].note = noteParts.join(' ');
    saveState(stateFile, state);
    console.log(JSON.stringify(state, null, 2));
    return;
  }

  console.error(`Unknown action: ${action}`);
  process.exit(2);
}

main();
