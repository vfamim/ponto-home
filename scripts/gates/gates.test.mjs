import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { checkContext } from './context.mjs';
import { changedFiles, git } from './lib.mjs';
import { checkMigrations } from './migrations.mjs';
import { checkPullRequest, checkSpecs } from './specs.mjs';

function repo(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'gates-'));
  t.after(() => rmSync(root, { recursive: true }));
  for (const [path, text] of Object.entries(files)) write(root, path, text);
  return root;
}
function write(root, path, text) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}
const spec = ({ id = 'SPEC-900', status = 'aprovada', criteria = '- **CA-1** Faz algo.' } = {}) =>
  `---\nid: ${id}\nstatus: ${status}\n---\n# T\n\n## Problema\n\n## Fora de escopo\n\n## Critérios de aceite\n\n${criteria}\n\n## Plano\n`;
const SPEC = 'docs/specs/900-x.md';
const product = [{ status: 'M', path: 'apps/web/src/App.tsx' }];

test('SPEC-001 CA-1: contexto aponta caminhos e comandos que não existem', (t) => {
  const root = repo(t, {
    'package.json': '{"scripts":{"test":"x"}}',
    'docs/a.md': '',
    'AGENTS.md': 'Veja `docs/a.md`, `docs/sumiu.md`, `supabase/migrations/NNN_x.sql`, `pnpm test` e `pnpm sumiu`.',
  });
  const errors = checkContext(root);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /docs\/sumiu\.md/);
  assert.match(errors[1], /pnpm sumiu/);
});

test('SPEC-001 CA-1: contexto longo demais falha', (t) => {
  const root = repo(t, { 'package.json': '{}', 'AGENTS.md': 'x\n'.repeat(121) });
  assert.match(checkContext(root)[0], /121 linhas/);
});

test('SPEC-001 CA-2: spec aprovada precisa estar completa', (t) => {
  assert.deepEqual(checkSpecs(repo(t, { [SPEC]: spec() })), []);
  assert.match(checkSpecs(repo(t, { [SPEC]: spec({ criteria: '[PREENCHER]' }) })).join(), /PREENCHER.*nenhum critério/);
  assert.match(checkSpecs(repo(t, { [SPEC]: spec({ id: 'SPEC-901' }) })).join(), /deveria ser "SPEC-900"/);
  assert.deepEqual(checkSpecs(repo(t, { [SPEC]: '---\nid: SPEC-900\nstatus: rascunho\n---\n[PREENCHER]' })), []);
});

test('SPEC-001 CA-3: spec implementada exige evidência por critério', (t) => {
  const criteria = '- **CA-1** Um.\n- **CA-2** Dois. (manual: visto no celular)\n- **CA-3** Três.';
  const root = repo(t, {
    [SPEC]: spec({ status: 'implementada', criteria }),
    // CA-10 must not count as evidence for CA-1.
    'apps/web/src/a.test.ts': "it('SPEC-900 CA-3: x'); it('SPEC-900 CA-10: y')",
  });
  const errors = checkSpecs(root);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /CA-1 sem evidência/);
});

test('SPEC-001 CA-4: PR de produto precisa citar spec aprovada ou justificar', (t) => {
  const root = repo(t, { [SPEC]: spec(), 'docs/specs/901-y.md': spec({ id: 'SPEC-901', status: 'rascunho' }) });
  const check = (body, files = product) => checkPullRequest(root, files, body).length;
  assert.equal(check('Spec: SPEC-900'), 0);
  assert.equal(check('Sem spec: correção de texto na tela'), 0);
  assert.equal(check('', [{ status: 'M', path: 'README.md' }]), 0);
  assert.equal(check('', [{ status: 'M', path: 'apps/web/src/__tests__/a.test.ts' }]), 0);
  assert.equal(check(''), 1);
  assert.equal(check('Sem spec:'), 1);
  assert.equal(check('<!-- Spec: SPEC-900 -->'), 1);
  assert.equal(check('Spec: SPEC-901'), 1);
  assert.equal(check('Spec: SPEC-999'), 1);
});

test('SPEC-001 CA-5: migrations têm regras de número, RLS e search_path', (t) => {
  const legacy = Object.fromEntries(
    Array.from({ length: 13 }, (_, i) => [`supabase/migrations/${String(i + 1).padStart(3, '0')}_a.sql`, 'CREATE TABLE antiga (id int);']),
  );
  const next = (sql, name = '014_b.sql') => checkMigrations(repo(t, { ...legacy, [`supabase/migrations/${name}`]: sql }));
  assert.deepEqual(next('CREATE TABLE public.t (id int);\nALTER TABLE public.t ENABLE ROW LEVEL SECURITY;'), []);
  assert.match(next('CREATE TABLE IF NOT EXISTS public.t (id int);').join(), /sem ENABLE ROW LEVEL SECURITY/);
  assert.match(next('CREATE FUNCTION f() RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$;').join(), /search_path/);
  assert.deepEqual(next('CREATE FUNCTION f() RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT 1 $$;'), []);
  assert.match(next('', '015_b.sql').join(), /esperado 014/);
});

test('SPEC-001 CA-5: migration já publicada não pode mudar', (t) => {
  const root = repo(t, { 'supabase/migrations/001_a.sql': 'SELECT 1;' });
  const commit = () => {
    git(root, 'add', '-A');
    git(root, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'x');
  };
  git(root, 'init', '-q');
  commit();
  const base = git(root, 'rev-parse', 'HEAD').trim();
  write(root, 'supabase/migrations/001_a.sql', 'SELECT 2;');
  write(root, 'supabase/migrations/002_b.sql', 'SELECT 1;');
  commit();
  const errors = checkMigrations(root, changedFiles(root, base));
  assert.equal(errors.length, 1);
  assert.match(errors[0], /001_a\.sql: migration já publicada/);
});
