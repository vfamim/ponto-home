// Migrations are applied by hand to a shared database, so mistakes must be caught before merge.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const DIR = 'supabase/migrations';
// 001-013 predate these rules and cannot be edited any more.
const LAST_LEGACY = 13;

export function checkMigrations(root, files = []) {
  const errors = [];
  for (const { status, path } of files) {
    if (path.startsWith(`${DIR}/`) && status !== 'A') {
      errors.push(`${path}: migration já publicada não pode ser alterada nem apagada; crie uma nova`);
    }
  }
  if (!existsSync(join(root, DIR))) return errors;

  readdirSync(join(root, DIR)).filter((n) => n.endsWith('.sql')).sort().forEach((name, index) => {
    const file = `${DIR}/${name}`;
    const number = name.match(/^(\d{3})_[a-z0-9_]+\.sql$/)?.[1];
    if (!number) return errors.push(`${file}: o nome deve ser NNN_descricao.sql`);
    if (Number(number) !== index + 1) {
      errors.push(`${file}: número fora de sequência (esperado ${String(index + 1).padStart(3, '0')})`);
    }
    if (Number(number) <= LAST_LEGACY) return;

    const sql = readFileSync(join(root, DIR, name), 'utf8').replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const block of sql.split(/(?=\bCREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\b)/i)) {
      const fn = block.match(/^CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+([\w."]+)/i)?.[1];
      if (fn && /SECURITY\s+DEFINER/i.test(block) && !/SET\s+search_path/i.test(block)) {
        errors.push(`${file}: função ${fn} é SECURITY DEFINER sem "SET search_path"`);
      }
    }
    for (const [, table] of sql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?((?:public\.)?\w+)(?=\s*\()/gi)) {
      const bare = table.replace(/^public\./i, '');
      if (!new RegExp(`ALTER\\s+TABLE\\s+(?:ONLY\\s+)?(?:public\\.)?${bare}\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY`, 'i').test(sql)) {
        errors.push(`${file}: tabela ${table} criada sem ENABLE ROW LEVEL SECURITY`);
      }
    }
  });
  return errors;
}
