// Spec format, evidence for each acceptance criterion, and the "every product change cites a spec" rule.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { walk } from './lib.mjs';

const DIR = 'docs/specs';
const STATUSES = ['rascunho', 'aprovada', 'implementada', 'cancelada'];
const SECTIONS = ['Problema', 'Fora de escopo', 'Critérios de aceite', 'Plano'];

export function parseSpec(text) {
  const front = text.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
  const field = (name) => front.match(new RegExp(`^${name}:\\s*(.*?)\\s*$`, 'm'))?.[1] ?? '';
  const sections = [...text.matchAll(/^## (.+?)\s*$/gm)].map((m) => m[1]);
  const criteria = [...text.matchAll(/^- \*\*(CA-\d+)\*\*:? (.+(?:\n {2,}.+)*)/gm)].map((m) => ({ id: m[1], text: m[2] }));
  return { id: field('id'), status: field('status'), sections, criteria };
}

export function loadSpecs(root) {
  if (!existsSync(join(root, DIR))) return [];
  return readdirSync(join(root, DIR))
    .filter((name) => name.endsWith('.md') && !['README.md', 'TEMPLATE.md'].includes(name))
    .map((name) => {
      const text = readFileSync(join(root, DIR, name), 'utf8');
      return { file: `${DIR}/${name}`, name, text, ...parseSpec(text) };
    });
}

export function checkSpecs(root) {
  const errors = [];
  const specs = loadSpecs(root);
  const tests = walk(root)
    .filter((p) => /\.test\.[cm]?[jt]sx?$/.test(p) || /^supabase\/tests\/.+\.sql$/.test(p))
    .map((p) => readFileSync(join(root, p), 'utf8'))
    .join('\n');
  const seen = new Set();

  for (const spec of specs) {
    const fail = (message) => errors.push(`${spec.file}: ${message}`);
    const number = spec.name.match(/^(\d{3})-[a-z0-9-]+\.md$/)?.[1];
    if (!number) fail('o nome deve ser NNN-titulo-em-minusculas.md');
    else if (spec.id !== `SPEC-${number}`) fail(`id "${spec.id}" deveria ser "SPEC-${number}"`);
    if (seen.has(spec.id)) fail(`id "${spec.id}" repetido`);
    seen.add(spec.id);
    if (!STATUSES.includes(spec.status)) fail(`status "${spec.status}" inválido (use ${STATUSES.join(', ')})`);
    if (['rascunho', 'cancelada'].includes(spec.status)) continue;

    for (const section of SECTIONS) if (!spec.sections.includes(section)) fail(`falta a seção "## ${section}"`);
    if (spec.text.includes('[PREENCHER')) fail('ainda há campos [PREENCHER]');
    if (spec.criteria.length === 0) fail('nenhum critério no formato "- **CA-1** ..."');
    const ids = spec.criteria.map((c) => c.id);
    if (new Set(ids).size !== ids.length) fail('há critérios com o mesmo id');

    if (spec.status !== 'implementada') continue;
    for (const { id, text } of spec.criteria) {
      const tested = new RegExp(`${spec.id} ${id}(?!\\d)`).test(tests);
      if (!tested && !/\(manual: .+\)/s.test(text)) {
        fail(`${id} sem evidência: cite "${spec.id} ${id}" num teste ou anote "(manual: como foi verificado)"`);
      }
    }
  }
  return errors;
}

export function isProductFile(path) {
  if (/(^|\/)__tests__\/|\.test\.|\.md$/.test(path)) return false;
  return /^(apps|packages)\/[^/]+\/src\/|^supabase\/(migrations|functions)\//.test(path);
}

/** PR rule: product changes need "Spec: SPEC-NNN" (approved or implemented) or "Sem spec: motivo". */
export function checkPullRequest(root, files, body) {
  if (!files.some((f) => isProductFile(f.path))) return [];
  const text = (body ?? '').replace(/<!--[\s\S]*?-->/g, '');
  const cited = [...text.matchAll(/^\s*Spec:\s*(SPEC-\d{3})/gim)].map((m) => m[1].toUpperCase());
  if (cited.length > 0) {
    const specs = loadSpecs(root);
    return cited.flatMap((id) => {
      const spec = specs.find((s) => s.id === id);
      if (!spec) return [`descrição do PR: ${id} não existe em ${DIR}/`];
      if (!['aprovada', 'implementada'].includes(spec.status)) return [`descrição do PR: ${id} está "${spec.status}"; aprove a spec antes`];
      return [];
    });
  }
  if (/^\s*Sem spec:[ \t]*\S.{9,}/im.test(text)) return [];
  return ['descrição do PR: há mudança de produto; inclua uma linha "Spec: SPEC-NNN" ou "Sem spec: motivo"'];
}
