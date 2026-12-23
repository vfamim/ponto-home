// Sobe Postgres e PostgREST descartáveis (precisa de Docker) e testa a migration 014 por HTTP,
// porque é na transação do PostgREST que a contagem pode se perder. Nunca toca em produção.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const name = `ponto-pin-${process.pid}`;
const POSTGREST = process.env.POSTGREST_IMAGE ?? 'postgrest/postgrest:v14.1';
const dir = fileURLToPath(new URL('..', import.meta.url));
const docker = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const sql = (text) => docker(['exec', '-i', `${name}-db`, 'psql', '-h', '127.0.0.1', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt'], text);
const migration = (number) => {
  const file = readdirSync(`${dir}/migrations`).find((f) => f.startsWith(number));
  return readFileSync(`${dir}/migrations/${file}`, 'utf8');
};

async function until(check) {
  for (let i = 0; ; i++) {
    try {
      return await check();
    } catch (error) {
      if (i === 100) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}

let url;
const QR = 'PONTO_KITCHEN_2026';
const punch = {
  input_log_type: 'clock_in',
  input_qr_code_value: QR,
  input_location_latitude: -8,
  input_location_longitude: -34,
  input_location_accuracy_meters: 10,
  input_location_captured_at: '2026-01-01T11:00:00Z',
};

async function rpc(fn, body, { ip = '203.0.113.1', query = '', headers = {}, method = 'POST' } = {}) {
  const res = await fetch(`${url}/rpc/${fn}${query}`, {
    method,
    headers: { 'content-type': 'application/json', ...(ip && { 'cf-connecting-ip': ip }), ...headers },
    body: method === 'POST' ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* CSV */ }
  return { status: res.status, data };
}
const verify = (pin, options) => rpc('verify_pin', { input_pin: pin }, options);
const register = (pin, extra = {}, options) => rpc('register_time_log_by_pin', { input_pin: pin, ...punch, ...extra }, options);
const attempts = () => Number(sql('SELECT count(*) FROM pin_attempts'));
const fail = async (times, options) => {
  for (let i = 0; i < times; i++) assert.deepEqual((await verify('0000', options)).data, []);
};

before(async () => {
  docker(['network', 'create', name]);
  docker(['run', '-d', '--name', `${name}-db`, '--network', name, '-e', 'POSTGRES_PASSWORD=x', 'postgres:17']);
  await until(() => sql('SELECT 1'));
  sql(readFileSync(`${dir}/tests/bootstrap.sql`, 'utf8'));
  for (const number of ['001', '002', '003', '006', '007', '013', '014', '014']) sql(migration(number));
  sql(`
    INSERT INTO auth.users VALUES
      ('00000000-0000-0000-0000-00000000000b', 'b', '{"full_name":"Bia"}'),
      ('00000000-0000-0000-0000-00000000000a', 'a', '{"full_name":"Ana","role":"worker"}');
    UPDATE profiles SET pin_code = '1234', boss_id = '00000000-0000-0000-0000-00000000000b' WHERE role = 'worker';
  `);
  docker(['run', '-d', '--name', `${name}-api`, '--network', name, '-p', '127.0.0.1::3000',
    '-e', `PGRST_DB_URI=postgres://authenticator:test@${name}-db/postgres`,
    '-e', 'PGRST_DB_ANON_ROLE=anon', '-e', 'PGRST_DB_SCHEMAS=public', POSTGREST]);
  url = `http://${docker(['port', `${name}-api`, '3000'])}`;
  await until(async () => assert.equal((await verify('1234')).status, 200));
});

after(() => {
  for (const args of [['rm', '-fv', `${name}-api`], ['rm', '-fv', `${name}-db`], ['network', 'rm', name]]) {
    try { docker(args); } catch { /* não chegou a ser criado */ }
  }
});

beforeEach(() => sql('TRUNCATE pin_attempts, time_logs'));

test('SPEC-002 CA-1: o 6º PIN errado é bloqueado, e o PIN certo também', async () => {
  await fail(5);
  for (const pin of ['0000', '1234']) {
    const blocked = await verify(pin);
    assert.equal(blocked.status, 429);
    assert.match(blocked.data.message, /Espere 15 minutos/);
  }
});

test('SPEC-002 CA-1: tentativas em paralelo não passam do limite', async () => {
  await Promise.all(Array.from({ length: 20 }, () => verify('0000')));
  assert.equal(attempts(), 5);
});

test('SPEC-002 CA-2: o bloqueio de 15 minutos passa sozinho', async () => {
  await fail(5);
  sql("UPDATE pin_attempts SET attempted_at = attempted_at - interval '16 minutes'");
  assert.equal((await verify('1234')).data[0].full_name, 'Ana');
});

test('SPEC-002 CA-3: 20 erros em 24 horas bloqueiam até completar um dia', async () => {
  sql("INSERT INTO pin_attempts (client_key, attempted_at) SELECT '203.0.113.1', now() - interval '2 hours' FROM generate_series(1, 20)");
  const blocked = await verify('1234');
  assert.equal(blocked.status, 429);
  assert.match(blocked.data.message, /Fale com o responsável/);
  sql("UPDATE pin_attempts SET attempted_at = now() - interval '25 hours'");
  assert.equal((await verify('1234')).status, 200);
});

test('SPEC-002 CA-4: bater ponto conta no mesmo limite e não grava batida com PIN errado', async () => {
  await fail(4);
  assert.deepEqual(await register('0000'), { status: 403, data: [] });
  assert.equal((await register('1234')).status, 429);
  assert.equal(sql('SELECT count(*) FROM time_logs'), '0');
});

test('SPEC-002 CA-5: uma origem bloqueada não afeta as outras', async () => {
  await fail(5);
  assert.equal((await verify('1234', { ip: '203.0.113.2' })).status, 200);
});

test('SPEC-002 CA-5: IPv6 conta por rede, e sem IP válido há uma origem só', async () => {
  await fail(3, { ip: '2001:db8:1:1::1' });
  await fail(2, { ip: '2001:db8:1:1:ffff::2' });
  assert.equal((await verify('1234', { ip: '2001:db8:1:1::3' })).status, 429);
  assert.equal((await verify('1234', { ip: '2001:db8:1:2::1' })).status, 200);
  await fail(5, { ip: null });
  assert.equal((await verify('1234', { ip: 'lixo' })).status, 429);
});

test('SPEC-002 CA-6: nenhum truque de URL ou cabeçalho revela o PIN sem contar', async () => {
  const queries = ['', '?limit=0', '?offset=5', '?pgrst_scalar=neq.[]', '?pgrst_scalar=match.(', '?pgrst_scalar->>message=match.(',
    '?pgrst_scalar->>0=match.(', '?pgrst_scalar->0=is.null', '?select=pgrst_scalar::int', '?select=pgrst_scalar::uuid',
    '?select=pgrst_scalar:pgrst_scalar->>message::int', '?select=pgrst_scalar:pgrst_scalar->>0::int', '?order=pgrst_scalar'];
  const headerSets = [{}, { accept: 'application/vnd.pgrst.object+json' }, { accept: 'text/csv' },
    { prefer: 'tx=rollback' }, { prefer: 'handling=strict,max-affected=0' }, { prefer: 'count=exact', range: '5-9' }];
  const calls = [
    ['verify', (pin, o) => verify(pin, o)],
    ['register', (pin, o) => register(pin, {}, o)],
    ['register com QR errado', (pin, o) => register(pin, { input_qr_code_value: 'x' }, o)],
    ['register com tipo inválido', (pin, o) => register(pin, { input_log_type: 'x' }, o)],
    ['register com latitude inválida', (pin, o) => register(pin, { input_location_latitude: 999 }, o)],
    ['register com longitude NaN', (pin, o) => register(pin, { input_location_longitude: 'NaN' }, o)],
  ];
  // Cada combinação usa um IP próprio; a contagem de todos sai numa consulta só.
  const cases = calls.flatMap(([label, call]) => queries.flatMap((query) => headerSets.map((headers) => ({ label, call, query, headers }))))
    .map((c, i) => ({ ...c, ip: `198.51.${i >> 8}.${i & 255}` }));
  const send = async (list, pin) => {
    const results = [];
    for (let i = 0; i < list.length; i += 20) {
      results.push(...await Promise.all(list.slice(i, i + 20).map((c) => c.call(pin, c))));
    }
    return results;
  };
  const wrong = await send(cases, '0000');
  const counted = new Set(sql('SELECT client_key FROM pin_attempts').split('\n'));
  assert.ok(counted.size > 50, 'o teste deveria incluir muitas chamadas contadas');
  const uncounted = cases.map((c, i) => ({ ...c, wrong: wrong[i] })).filter((c) => !counted.has(c.ip));
  const right = await send(uncounted, '1234');
  const leaks = uncounted.filter((c, i) => !isDeepStrictEqual(c.wrong, right[i]))
    .map((c) => `${c.label} ${c.query} ${JSON.stringify(c.headers)}`);
  assert.deepEqual(leaks, []);
});

test('SPEC-002 CA-6: GET não confere PIN', async () => {
  for (const pin of ['0000', '1234']) {
    assert.equal((await rpc('verify_pin', null, { method: 'GET', query: `?input_pin=${pin}` })).status, 405);
  }
});

test('SPEC-002 CA-7: a mensagem de bloqueio chega ao app pelo cliente do Supabase', async () => {
  const { createClient } = createRequire(new URL('../../apps/web/package.json', import.meta.url))('@supabase/supabase-js');
  const toPostgrest = (input, init) => fetch(String(input).replace('/rest/v1', ''), {
    ...init,
    // O PostgREST de teste não valida JWT; no Supabase real a chave anon é um JWT.
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' },
  });
  const client = createClient(url, 'anon', { global: { fetch: toPostgrest } });

  const wrong = await client.rpc('verify_pin', { input_pin: '0000' });
  assert.equal(wrong.error, null);
  assert.deepEqual(wrong.data, []);
  const rejected = await client.rpc('register_time_log_by_pin', { input_pin: '0000', ...punch });
  assert.ok(rejected.error, 'PIN errado não pode parecer sucesso');
  assert.equal(rejected.data, null);
  await fail(3, { ip: '203.0.113.9' });
  const blocked = await client.rpc('verify_pin', { input_pin: '1234' });
  assert.match(blocked.error.message, /Espere 15 minutos/);
});

test('SPEC-002 CA-7: o app já instalado continua funcionando', async () => {
  const { data } = await verify('1234');
  assert.deepEqual(data, [{
    user_id: '00000000-0000-0000-0000-00000000000a',
    full_name: 'Ana',
    boss_id: '00000000-0000-0000-0000-00000000000b',
  }]);
  assert.equal((await register('1234')).status, 200);
  assert.equal((await register('1234', { input_notes: 'Consulta' })).status, 200);
  assert.equal(sql("SELECT string_agg(coalesce(notes, '-'), ',' ORDER BY logged_at) FROM time_logs"), '-,Consulta');
});

test('SPEC-002 CA-8: ninguém de fora lê ou apaga as tentativas', async () => {
  await fail(1);
  for (const method of ['GET', 'DELETE']) {
    const res = await fetch(`${url}/pin_attempts?id=gt.0`, { method });
    assert.equal(res.status, 401);
  }
  for (const fn of ['pin_guard', 'pin_record_failure', 'pin_client_key']) assert.equal((await rpc(fn, {})).status, 401);
  assert.equal(sql("SELECT bool_or(has_table_privilege('authenticated', 'pin_attempts', p)) FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) p"), 'f');
});

test('SPEC-002 CA-8: tentativas com mais de 24 horas são apagadas', async () => {
  sql("INSERT INTO pin_attempts (client_key, attempted_at) VALUES ('192.0.2.1', now() - interval '25 hours')");
  await fail(1);
  assert.equal(attempts(), 1);
});
