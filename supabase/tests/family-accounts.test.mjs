// Testa a migration 017 num Postgres descartável (precisa de Docker). Nunca toca em produção.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const name = `ponto-familia-${process.pid}`;
const dir = fileURLToPath(new URL('..', import.meta.url));
const psql = ['exec', '-i', name, 'psql', '-h', '127.0.0.1', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt'];
const docker = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const sql = (text) => docker(psql, text);
const migration = (number) =>
  readFileSync(`${dir}/migrations/${readdirSync(`${dir}/migrations`).find((f) => f.startsWith(number))}`, 'utf8');
const BIA = '00000000-0000-0000-0000-00000000000b';
const CAIO = '00000000-0000-0000-0000-00000000000c';
const createSql = (user, pin) => `SET request.uid = '${user}'; SET ROLE authenticated; SELECT create_worker_profile('Ana', '${pin}');`;
const create = (user, pin) => sql(createSql(user, pin));
const denied = (fn, pattern) => assert.throws(fn, (error) => pattern.test(error.stderr));
const LIMIT = /Limite de 3 funcionárias ativas/;
const PIN = /profiles_active_pin_key/;
const active = (user) => Number(sql(`SELECT count(*) FROM profiles WHERE boss_id = '${user}' AND active`));

before(async () => {
  docker(['run', '-d', '--name', name, '-e', 'POSTGRES_PASSWORD=x', 'postgres:17']);
  for (let i = 0; ; i++) {
    try { sql('SELECT 1'); break; } catch (error) {
      if (i === 100) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  sql(readFileSync(`${dir}/tests/bootstrap.sql`, 'utf8'));
  sql(`CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.uid', true), '')::uuid $$;
       GRANT USAGE ON SCHEMA auth TO authenticated;
       CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto SCHEMA extensions;
       ALTER TABLE auth.users ADD instance_id uuid, ADD encrypted_password text, ADD email_confirmed_at timestamptz,
         ADD role text, ADD aud text, ADD created_at timestamptz, ADD updated_at timestamptz;`);
  for (const number of ['001', '002', '012']) sql(migration(number));
  sql(`INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ('${BIA}', 'bia', '{"full_name":"Bia"}'), ('${CAIO}', 'caio', '{"full_name":"Caio"}');`);
});
after(() => {
  try { docker(['rm', '-fv', name]); } catch { /* não chegou a ser criado */ }
});
beforeEach(() => sql("DELETE FROM auth.users WHERE email LIKE 'worker%'"));

test('SPEC-004 CA-3: quem já passa do limite continua, e PIN repetido impede a migration', () => {
  for (const pin of ['1111', '2222', '3333', '4444', '4444']) create(BIA, pin);
  denied(() => sql(migration('017')), PIN);
  assert.equal(sql("SELECT count(*) FROM pg_trigger WHERE tgname = 'limit_active_workers'"), '0');
  sql("UPDATE profiles SET pin_code = '5555' WHERE id = (SELECT id FROM profiles WHERE pin_code = '4444' LIMIT 1)");
  sql(migration('017'));
  sql(migration('017'));
  sql(`SET request.uid = '${BIA}'; SET ROLE authenticated; UPDATE profiles SET pin_code = '6666', active = true WHERE pin_code = '1111'`);
  assert.equal(active(BIA), 5);
  denied(() => create(BIA, '7777'), LIMIT);
});

test('SPEC-004 CA-1: PIN não se repete entre ativas, nem em outra casa', () => {
  create(BIA, '1111');
  denied(() => create(CAIO, '1111'), PIN);
  assert.equal(active(CAIO), 0);
  assert.equal(sql("SELECT count(*) FROM auth.users WHERE email LIKE 'worker%'"), '1', 'não sobra conta pela metade');
  create(CAIO, '2222');
  denied(() => sql("UPDATE profiles SET pin_code = '1111' WHERE pin_code = '2222'"), PIN);
  // Desativada libera o PIN, e só volta com outro.
  sql("UPDATE profiles SET active = false WHERE pin_code = '1111'");
  create(CAIO, '1111');
  denied(() => sql(`UPDATE profiles SET active = true WHERE boss_id = '${BIA}'`), PIN);
});

test('SPEC-004 CA-2: a quarta ativa é barrada ao cadastrar e ao reativar', () => {
  for (const pin of ['1111', '2222', '3333']) create(BIA, pin);
  denied(() => create(BIA, '4444'), LIMIT);
  create(CAIO, '4444');
  sql("UPDATE profiles SET active = false WHERE pin_code = '1111'");
  create(BIA, '5555');
  denied(() => sql("UPDATE profiles SET active = true WHERE pin_code = '1111'"), LIMIT);
  assert.equal(active(BIA), 3);
});

test('SPEC-004 CA-2: cadastros ao mesmo tempo não passam do limite', async () => {
  await Promise.all(['1111', '2222', '3333', '4444', '5555', '6666'].map((pin) => new Promise((resolve) => {
    execFile('docker', psql, resolve).stdin.end(createSql(BIA, pin));
  })));
  assert.equal(active(BIA), 3);
});
