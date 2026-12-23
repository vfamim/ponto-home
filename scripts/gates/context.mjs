// Keeps AGENTS.md / CLAUDE.md short and true: paths and pnpm scripts they cite must exist.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { walk } from './lib.mjs';

const MAX_LINES = 120;
const PNPM_BUILTINS = new Set(['install', 'add', 'audit', 'exec', 'update', 'dlx']);

export function checkContext(root) {
  const errors = [];
  const scripts = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts ?? {};
  const files = walk(root).filter((p) => /(^|\/)(AGENTS|CLAUDE)\.md$/.test(p));
  if (!files.includes('AGENTS.md')) errors.push('AGENTS.md: não existe na raiz');

  for (const file of files) {
    const text = readFileSync(join(root, file), 'utf8');
    const lines = text.trimEnd().split('\n').length;
    if (lines > MAX_LINES) {
      errors.push(`${file}: ${lines} linhas (máximo ${MAX_LINES}); mova o detalhe para docs/ e aponte para lá`);
    }

    const exists = (path) => existsSync(join(root, path)) || existsSync(join(root, dirname(file), path));
    const cited = [
      ...[...text.matchAll(/`([^`\s]+)`/g)].map((m) => m[1]).filter(isRepoPath),
      ...[...text.matchAll(/\]\(([^)#\s]+)[^)]*\)/g)].map((m) => m[1]).filter((p) => !p.includes('://')),
      ...[...text.matchAll(/^@(\S+)$/gm)].map((m) => m[1]),
    ];
    for (const path of new Set(cited)) {
      if (!exists(path)) errors.push(`${file}: cita "${path}", que não existe`);
    }
    for (const [, name] of text.matchAll(/`pnpm ([a-z][\w:-]*)/g)) {
      if (!scripts[name] && !PNPM_BUILTINS.has(name)) {
        errors.push(`${file}: cita "pnpm ${name}", que não existe no package.json`);
      }
    }
  }
  return errors;
}

// Only tokens rooted in a top-level folder count, so `@/lib/x`, globs and NNN placeholders are ignored.
function isRepoPath(token) {
  return /^(apps|packages|supabase|scripts|docs|\.github|\.claude)\/[\w./-]+$/.test(token) && !token.includes('NNN');
}
