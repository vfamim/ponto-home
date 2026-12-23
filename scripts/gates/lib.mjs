import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

export function git(root, ...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' });
}

/** Files changed since `base`, as [{ status: 'A' | 'M' | 'D', path }]. Renames count as D + A. */
export function changedFiles(root, base) {
  return git(root, 'diff', '--name-status', '--no-renames', '-z', `${base}...HEAD`)
    .split('\0')
    .filter(Boolean)
    .reduce((acc, token, i, all) => {
      if (i % 2 === 0) acc.push({ status: token[0], path: all[i + 1] });
      return acc;
    }, []);
}

const SKIP = new Set(['node_modules', 'dist', 'coverage', '.git', '.agents', '.vercel']);

/** Every file under `dir`, relative to `root`, with "/" separators. */
export function walk(root, dir = '') {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    if (SKIP.has(entry.name)) return [];
    const path = dir ? `${dir}/${entry.name}` : entry.name;
    return entry.isDirectory() ? walk(root, path) : [path];
  });
}
