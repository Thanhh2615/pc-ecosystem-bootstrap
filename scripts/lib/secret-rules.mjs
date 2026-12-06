import fs from 'node:fs';
import path from 'node:path';

const FORBIDDEN_BASENAMES = new Set(['.env', 'id_rsa', 'id_ed25519', 'oauth_creds.json']);
const ALLOWED_ENV_TEMPLATES = new Set(['.env.example', '.env.sample', '.env.template']);
const FORBIDDEN_EXT_PATTERNS = [
  /^\.env\..+/i,
  /\.env$/i,
  /\.(?:sqlite|sqlite3|sqlite-wal|sqlite-shm|db)$/i,
  /\.(?:pem|key|pfx|p12|kdbx)$/i,
  /\.(?:enc|7z|zip|rar|tar|tgz)$/i,
  /\.tar\.(?:gz|zst|xz|bz2)$/i
];

const IGNORED_DIRS = new Set(['.git', '.local-state', 'node_modules', 'tmp', 'staging']);

const CONTENT_RULES = [
  { id: 'PRIVATE_KEY_PEM', regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g },
  { id: 'GITHUB_TOKEN', regex: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,})\b/g },
  { id: 'GOOGLE_API_KEY', regex: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { id: 'SLACK_TOKEN', regex: /\bxox[baprs]-[0-9A-Za-z-]{15,}\b/g },
  { id: 'SECRET_TOKEN', regex: /\bsk-[A-Za-z0-9_-]{20,}\b/g },
  { id: 'JWT_TOKEN', regex: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
  {
    id: 'PRIVATE_IPV4',
    regex: /\b(?:192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/g
  },
  { id: 'INTERNAL_HOST', regex: /\bgitlab\.local\b/gi },
  { id: 'HARDCODED_USER_PATH', regex: /\bC:(?:\\+|\/+)Users(?:\\+|\/+)Vitech\b/gi }
];

export function scanFilePath(relPath) {
  if (!relPath) return null;
  const normalized = relPath.replace(/\\/g, '/');
  const base = path.posix.basename(normalized);
  if (ALLOWED_ENV_TEMPLATES.has(base.toLowerCase())) return null;
  if (FORBIDDEN_BASENAMES.has(base.toLowerCase())) {
    return { ruleId: 'FORBIDDEN_EXT', message: `Forbidden sensitive filename: ${base}` };
  }
  for (const pattern of FORBIDDEN_EXT_PATTERNS) {
    if (pattern.test(base)) {
      return { ruleId: 'FORBIDDEN_EXT', message: `Forbidden sensitive/archive extension: ${base}` };
    }
  }
  return null;
}

function decodeBufferForScan(buffer) {
  if (!buffer || buffer.length === 0) return '';
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(buffer.subarray(2));
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(buffer.subarray(2));
  }
  const sampleLen = Math.min(buffer.length, 512);
  let oddNulls = 0;
  for (let i = 1; i < sampleLen; i += 2) {
    if (buffer[i] === 0x00) oddNulls += 1;
  }
  if (sampleLen >= 8 && oddNulls / Math.floor(sampleLen / 2) > 0.3) {
    return new TextDecoder('utf-16le').decode(buffer);
  }
  return buffer.toString('utf8');
}

function redactLine(line) {
  let sanitized = line;
  for (const rule of CONTENT_RULES) {
    const fresh = new RegExp(rule.regex.source, rule.regex.flags);
    sanitized = sanitized.replace(fresh, `[REDACTED:${rule.id}]`);
  }
  return sanitized.slice(0, 160);
}

export function scanBuffer(buffer, relPath = '') {
  if (!buffer || buffer.length === 0) return [];
  const text = decodeBufferForScan(buffer);
  const lines = text.split(/\r?\n/);
  const findings = [];

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    if (!line) continue;
    for (const rule of CONTENT_RULES) {
      const fresh = new RegExp(rule.regex.source, rule.regex.flags);
      if (fresh.test(line)) {
        findings.push({
          file: relPath,
          ruleId: rule.id,
          line: idx + 1,
          snippet: redactLine(line.trim())
        });
      }
    }
  }
  return findings;
}

export function scanDirectory(rootDir, currentRel = '') {
  const targetDir = currentRel ? path.join(rootDir, currentRel) : rootDir;
  if (!fs.existsSync(targetDir)) return [];
  const entries = fs.readdirSync(targetDir, { withFileTypes: true });
  const results = [];

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      const childRel = currentRel ? `${currentRel}/${entry.name}` : entry.name;
      results.push(...scanDirectory(rootDir, childRel));
      continue;
    }
    if (!entry.isFile()) continue;
    const fileRel = currentRel ? `${currentRel}/${entry.name}` : entry.name;
    const pathViolation = scanFilePath(fileRel);
    if (pathViolation) {
      results.push({ file: fileRel, ruleId: pathViolation.ruleId, line: 0, snippet: pathViolation.message });
      continue;
    }
    const buf = fs.readFileSync(path.join(rootDir, fileRel));
    results.push(...scanBuffer(buf, fileRel));
  }
  return results;
}
