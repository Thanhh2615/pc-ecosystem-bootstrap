import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve('D:/electron-project/pc-ecosystem-bootstrap');

const EXPECTED_SKILLS = [
  '00-ecosystem-orchestrator',
  '01-preflight-and-machine-map',
  '02-core-runtimes-toolchains',
  '03-desktop-apps-and-ides',
  '04-ai-harnesses-and-clis',
  '05-rules-skills-plugins-hooks',
  '06-mcp-servers-provisioning',
  '07-vault-and-local-projects',
  '08-gateways-pm2-and-verify',
  '09-sync-and-update-vault'
];

function parseFrontmatter(markdown) {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  if (!match) return null;
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.+)$/);
    if (kv) {
      meta[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, '');
    }
  }
  return meta;
}

test('root README and cross-agent entrypoints (AGENTS.md, GEMINI.md, CLAUDE.md) exist and enforce security', () => {
  const readmePath = path.join(REPO_ROOT, 'README.md');
  assert.equal(fs.existsSync(readmePath), true, 'Missing README.md');
  const readme = fs.readFileSync(readmePath, 'utf8');
  assert.equal(readme.includes('winget install'), true, 'README must include blank-PC winget bootstrap snippet');
  assert.equal(readme.includes('pc-ecosystem-bootstrap'), true);

  for (const entryName of ['AGENTS.md', 'GEMINI.md', 'CLAUDE.md']) {
    const p = path.join(REPO_ROOT, entryName);
    assert.equal(fs.existsSync(p), true, `Missing ${entryName}`);
    const content = fs.readFileSync(p, 'utf8');
    assert.equal(
      content.includes('.agents/skills/00-ecosystem-orchestrator/SKILL.md'),
      true,
      `${entryName} must point to 00-ecosystem-orchestrator`
    );
    assert.equal(
      /never.*passphrase.*chat|không bao giờ.*mật khẩu.*chat/i.test(content),
      true,
      `${entryName} must forbid passphrase entry in chat`
    );
  }
});

test('every skill in .agents/skills has matching frontmatter name, forward-slash links, <300 lines, and required sections', () => {
  const skillsRoot = path.join(REPO_ROOT, '.agents', 'skills');
  assert.equal(fs.existsSync(skillsRoot), true, 'Missing .agents/skills directory');

  const actualFolders = fs
    .readdirSync(skillsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  assert.deepEqual(actualFolders, EXPECTED_SKILLS, 'Skill folders must match all 10 expected skills 00..09');

  for (const folder of actualFolders) {
    const skillPath = path.join(skillsRoot, folder, 'SKILL.md');
    assert.equal(fs.existsSync(skillPath), true, `Missing SKILL.md in ${folder}`);
    const raw = fs.readFileSync(skillPath, 'utf8');
    const lines = raw.split(/\r?\n/);
    assert.ok(lines.length < 300, `SKILL.md in ${folder} exceeds 300 lines (${lines.length})`);

    const meta = parseFrontmatter(raw);
    assert.ok(meta, `Missing YAML frontmatter in ${folder}/SKILL.md`);
    assert.equal(meta.name, folder, `Frontmatter name "${meta.name}" must match folder "${folder}"`);
    assert.ok(
      meta.description && meta.description.length >= 40 && meta.description.length <= 600,
      `Invalid description length in ${folder}/SKILL.md`
    );

    const backslashLinks = raw.match(/\]\([^)]*\\[^)]*\)/g);
    assert.equal(backslashLinks, null, `Windows backslash found in markdown link inside ${folder}/SKILL.md`);

    if (/^0[1-8]-/.test(folder)) {
      for (const heading of ['## Preconditions', '## Procedure', '## Verification', '## Checkpoint']) {
        assert.equal(raw.includes(heading), true, `Missing "${heading}" in ${folder}/SKILL.md`);
      }
      assert.equal(raw.includes('scripts/state-tracker.mjs'), true, `${folder}/SKILL.md must update state-tracker.mjs`);
    }
    if (folder.startsWith('07-') || folder.startsWith('09-')) {
      assert.equal(
        /Start-Process powershell|TTY|Read-Host -AsSecureString/i.test(raw),
        true,
        `${folder}/SKILL.md must enforce isolated interactive TTY passphrase entry`
      );
    }
  }
});
