import fs from 'node:fs';
import path from 'node:path';

function cleanPathValue(raw) {
  const normalized = String(raw ?? '').normalize('NFC').trim();
  if (!normalized) return '';
  return normalized.replace(/[\\/]+$/, '');
}

function addPathVariants(vars, key, rawPath) {
  const base = cleanPathValue(rawPath);
  vars[key] = base;
  vars[`${key}_POSIX`] = base.replace(/\\/g, '/');
  vars[`${key}_JSON`] = base.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function buildTemplateVars(profile = {}) {
  const userHome = cleanPathValue(profile.userHome || process.env.USERPROFILE || '');
  const localAppData = cleanPathValue(profile.localAppData || (userHome ? `${userHome}\\AppData\\Local` : ''));
  const roamingAppData = cleanPathValue(profile.roamingAppData || (userHome ? `${userHome}\\AppData\\Roaming` : ''));
  const dataRoot = cleanPathValue(profile.dataRoot || 'D:');

  const vars = {};
  addPathVariants(vars, 'USER_HOME', userHome);
  addPathVariants(vars, 'LOCALAPPDATA', localAppData);
  addPathVariants(vars, 'APPDATA', roamingAppData);
  addPathVariants(vars, 'DATA_ROOT', dataRoot);

  vars.DATA_ROOT_MODE = String(profile.dataRootMode || 'physical-drive').normalize('NFC');
  vars.INSTALL_PROFILE = String(profile.installProfile || 'full').normalize('NFC');
  vars.GIT_USER_NAME = String(profile.gitUserName || 'thanhthanh2615').normalize('NFC');
  vars.GIT_USER_EMAIL = String(profile.gitUserEmail || '<GIT_USER_EMAIL_PLACEHOLDER>').normalize('NFC');
  vars.INTERNAL_GITLAB_HOST = String(profile.internalGitlabHost || '<INTERNAL_GITLAB_HOST>').normalize('NFC');
  vars.VAULT_REPO = String(profile.vaultRepo || 'Thanhh2615/pc-ecosystem-vault').normalize('NFC');
  return vars;
}

export function renderTemplateString(template, vars, targetExt = '') {
  const source = String(template ?? '').normalize('NFC');
  const rendered = source.replace(/\{\{([A-Z0-9_]+)\}\}/g, (fullMatch, varName) => {
    if (Object.prototype.hasOwnProperty.call(vars, varName)) {
      return vars[varName];
    }
    return fullMatch;
  });

  const unresolved = rendered.match(/\{\{[A-Z0-9_]+\}\}/g);
  if (unresolved) {
    const err = new Error(`Unresolved template variable(s): ${[...new Set(unresolved)].join(', ')}`);
    err.code = 'ERR_UNRESOLVED_TEMPLATE_VAR';
    throw err;
  }

  if (targetExt.toLowerCase() === '.json') {
    try {
      JSON.parse(rendered);
    } catch (parseErr) {
      const err = new Error(`Rendered output is invalid JSON: ${parseErr.message}`);
      err.code = 'ERR_INVALID_RENDERED_JSON';
      throw err;
    }
  }
  return rendered;
}

export function renderFileWithBackup(srcFile, destFile, vars, options = {}) {
  const raw = fs.readFileSync(srcFile, 'utf8');
  const cleanDest = destFile.replace(/\.tmpl$/i, '');
  const ext = path.extname(cleanDest);
  const content = renderTemplateString(raw, vars, ext);

  if (options.dryRun) {
    return { destFile: cleanDest, bytes: Buffer.byteLength(content, 'utf8'), dryRun: true };
  }

  fs.mkdirSync(path.dirname(cleanDest), { recursive: true });
  if (options.backup !== false && fs.existsSync(cleanDest)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    fs.copyFileSync(cleanDest, `${cleanDest}.bak-${stamp}`);
  }
  fs.writeFileSync(cleanDest, content, 'utf8');
  return { destFile: cleanDest, bytes: Buffer.byteLength(content, 'utf8'), dryRun: false };
}
