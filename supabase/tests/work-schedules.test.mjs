// Testa as migrations 015 e 016 num Postgres descartável (precisa de Docker). Nunca toca em produção.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const name = `ponto-jornada-${process.pid}`;
const dir = fileURLToPath(new URL('..', import.meta.url));
const docker = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const sql = (text) => docker(['exec', '-i', name, 'psql', '-h', '127.0.0.1', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt'], text);
const migration = (number) =>
  readFileSync(`${dir}/migrations/${readdirSync(`${dir}/migrations`).find((f) => f.startsWith(number))}`, 'utf8');

const BIA = '00000000-0000-0000-0000-00000000000b';
const CAIO = '00000000-0000-0000-0000-00000000000c';
const JAIME = '00000000-0000-0000-0000-00000000000d';
const ANA = '00000000-0000-0000-0000-00000000000a';
const EVA = '00000000-0000-0000-0000-00000000000e';

const as = (user, text) => sql(`SET request.uid = '${user}'; SET ROLE authenticated; ${text}`);
const rows = (user, query) => JSON.parse(as(user, `SELECT coalesce(json_agg(q), '[]') FROM (${query}) q`));
const denied = (fn, pattern) => assert.throws(fn, (error) => pattern.test(error.stderr));

// 2026-03-02 é uma segunda-feira.
const weekdays = (from, to, starts_at, ends_at, break_minutes) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ weekday: from + i, starts_at, ends_at, break_minutes }));
const save = (days, { user = BIA, worker = ANA, start = '2026-03-02', tolerance } = {}) =>
  as(user, `SELECT save_work_schedule('${worker}', '${start}', '${JSON.stringify(days)}'${tolerance === undefined ? '' : `, ${tolerance}`})`);
const TYPES = ['clock_in', 'lunch_start', 'lunch_end', 'clock_out'];
/** Horários locais na ordem entrada, almoço, volta, saída. null = não bateu. */
const punch = (date, times, worker = ANA) => sql(times.map((time, i) => (time
  ? `INSERT INTO time_logs (worker_id, boss_id, log_type, qr_code_value, logged_at)
     SELECT id, boss_id, '${TYPES[i]}', 'x', timestamp '${date} ${time}' AT TIME ZONE 'America/Sao_Paulo' FROM profiles WHERE id = '${worker}';`
  : '')).join('\n'));
const day = (date, { user = BIA, worker = ANA } = {}) =>
  rows(user, `SELECT * FROM attendance_days WHERE work_date = '${date}' AND worker_id = '${worker}'`)[0];
const has = (actual, expected) => assert.partialDeepStrictEqual(actual, expected);
const TODAY = "(now() AT TIME ZONE 'America/Sao_Paulo')::date";
const today = () => sql(`SELECT ${TODAY}`);
const everyDay = weekdays(0, 6, '08:00', '17:00', 60);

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
       GRANT USAGE ON SCHEMA auth TO anon, authenticated;`);
  sql(migration('001'));
  // Como em produção: logged_at tem fuso.
  sql(`DROP INDEX idx_time_logs_worker_date, idx_time_logs_boss_date;
       ALTER TABLE time_logs ALTER COLUMN logged_at TYPE timestamptz;`);
  for (const number of ['002', '006', '008', '009', '011']) sql(migration(number));
  sql(`
    INSERT INTO auth.users VALUES
      ('${BIA}', 'bia', '{"full_name":"Bia"}'), ('${CAIO}', 'caio', '{"full_name":"Caio"}'), ('${JAIME}', 'jaime', '{"full_name":"Jaime"}'),
      ('${ANA}', 'ana', '{"full_name":"Ana","role":"worker"}'), ('${EVA}', 'eva', '{"full_name":"Eva","role":"worker"}');
    UPDATE profiles SET boss_id = '${BIA}' WHERE id = '${ANA}';
    UPDATE profiles SET boss_id = '${CAIO}' WHERE id = '${EVA}';
    INSERT INTO boss_assistant_delegations (assistant_id, boss_id) VALUES ('${JAIME}', '${BIA}');
    -- Justificativa antiga, gravada em nome do assistente.
    INSERT INTO justifications (worker_id, boss_id, absence_date, reason) VALUES ('${ANA}', '${JAIME}', '2026-03-03', 'médico');
  `);
  sql(migration('015'));
  assert.equal(sql('SELECT boss_id FROM justifications'), BIA, 'a migration corrige justificativas antigas');
  sql(migration('015'));
});

after(() => {
  try { docker(['rm', '-fv', name]); } catch { /* não chegou a ser criado */ }
});

beforeEach(() => sql('TRUNCATE time_logs, justifications, work_schedules CASCADE; UPDATE profiles SET active = true'));

test('SPEC-003 CA-2: jornada impossível não é salva, e o erro diz o dia', () => {
  denied(() => save([{ weekday: 2, starts_at: '17:00', ends_at: '08:00', break_minutes: 0 }]), /Corrija terça: a saída/);
  denied(() => save([{ weekday: 6, starts_at: '08:00', ends_at: '09:00', break_minutes: 60 }]), /Corrija sábado: o almoço/);
  denied(() => save([]), /pelo menos um dia/);
  denied(() => save([...weekdays(1, 1, '08:00', '12:00', 0), ...weekdays(1, 1, '13:00', '17:00', 0)]), /repetido/);
  assert.equal(sql('SELECT count(*) FROM work_schedules'), '0');
});

test('SPEC-003 CA-3: a jornada nova só vale a partir da data de início', () => {
  save(weekdays(1, 5, '08:00', '17:00', 60));
  save(weekdays(1, 5, '08:00', '14:00', 0), { start: '2026-03-04' });
  assert.equal(day('2026-03-03').expected_minutes, 480);
  assert.equal(day('2026-03-04').expected_minutes, 360);
  // Salvar de novo na mesma data corrige; excluir volta à anterior.
  save(weekdays(1, 5, '08:00', '13:00', 0), { start: '2026-03-04' });
  assert.equal(day('2026-03-04').expected_minutes, 300);
  as(BIA, "DELETE FROM work_schedules WHERE starts_on = '2026-03-04'");
  assert.equal(day('2026-03-04').expected_minutes, 480);
});

test('SPEC-003 CA-4: cada responsável só vê e altera as próprias funcionárias', () => {
  save(everyDay);
  save(everyDay, { user: CAIO, worker: EVA });
  denied(() => save(everyDay, { user: CAIO }), /não encontrada/);
  denied(() => save(everyDay, { user: JAIME }), /não encontrada/);
  for (const user of [CAIO, JAIME]) as(user, `DELETE FROM work_schedules WHERE worker_id = '${ANA}'`);
  const seen = (user) => rows(user, 'SELECT DISTINCT worker_id FROM attendance_days').map((r) => r.worker_id);
  assert.deepEqual(seen(BIA), [ANA]);
  assert.deepEqual(seen(CAIO), [EVA]);
  assert.deepEqual(seen(JAIME), []);
  assert.equal(rows(CAIO, 'SELECT * FROM work_schedule_days').length, 7);
  denied(() => as(BIA, 'DELETE FROM work_schedule_days'), /permission denied/);
  for (const object of ['work_schedules', 'work_schedule_days', 'attendance_days']) {
    denied(() => sql(`SET ROLE anon; SELECT * FROM ${object}`), /permission denied/);
  }
  denied(() => sql(`SET ROLE anon; SELECT save_work_schedule('${ANA}', '2026-03-02', '[]')`), /permission denied/);
});

test('SPEC-003 CA-5: saldo é o trabalhado menos o combinado do dia', () => {
  save(weekdays(1, 5, '08:00', '15:00', 60));
  punch('2026-03-02', ['08:00', '12:00', '13:00', '16:00']);
  has(day('2026-03-02'), { status: 'complete', worked_minutes: 420, expected_minutes: 360, balance_minutes: 60 });
});

test('SPEC-003 CA-6: dia combinado sem batida é falta', () => {
  save(weekdays(1, 5, '08:00', '17:00', 60));
  has(day('2026-03-02'), { status: 'absent', balance_minutes: -480 });
});

test('SPEC-003 CA-8: dia não combinado é folga, e o que for trabalhado é extra', () => {
  save(weekdays(1, 5, '08:00', '17:00', 60));
  has(day('2026-03-07'), { status: 'day_off', balance_minutes: 0 });
  punch('2026-03-08', ['08:00', null, null, '10:00']);
  has(day('2026-03-08'), { status: 'complete', expected_minutes: 0, balance_minutes: 120 });
});

test('SPEC-003 CA-7 e CA-17: falta justificada não gera saldo negativo, seja quem for que registrou', () => {
  save(weekdays(1, 5, '08:00', '17:00', 60));
  for (const [user, date] of [[BIA, '2026-03-02'], [JAIME, '2026-03-03']]) {
    as(user, `INSERT INTO justifications (worker_id, boss_id, absence_date, reason) VALUES ('${ANA}', '${user}', '${date}', 'feriado')`);
    has(day(date), { status: 'justified', balance_minutes: 0, justification: 'feriado' });
  }
  // Registrar de novo troca o motivo.
  as(BIA, `INSERT INTO justifications (worker_id, boss_id, absence_date, reason) VALUES ('${ANA}', '${BIA}', '2026-03-03', 'médico')
           ON CONFLICT (worker_id, absence_date) DO UPDATE SET reason = EXCLUDED.reason, boss_id = EXCLUDED.boss_id`);
  assert.equal(day('2026-03-03').justification, 'médico');
  denied(() => as(CAIO, `INSERT INTO justifications (worker_id, boss_id, absence_date, reason) VALUES ('${ANA}', '${CAIO}', '2026-03-04', 'x')`), /row-level security/);
});

test('SPEC-003 CA-9: batida que falta, repetida ou fora de ordem deixa o dia sem saldo e é apontada', () => {
  save(weekdays(1, 5, '08:00', '17:00', 60));
  const cases = [
    ['2026-03-02', ['08:00', '12:00', '13:00', null], ['missing_clock_out']],
    ['2026-03-03', [null, '12:00', '13:00', '17:00'], ['missing_clock_in']],
    ['2026-03-04', ['08:00', null, null, '17:00'], ['missing_lunch_start', 'missing_lunch_end']],
    ['2026-03-05', ['08:00', '12:00', null, '17:00'], ['missing_lunch_end']],
    ['2026-03-06', ['08:00', '13:00', '12:00', '17:00'], ['wrong_order']],
  ];
  for (const [date, times, issues] of cases) {
    punch(date, times);
    has(day(date), { status: 'incomplete', balance_minutes: null, issues });
  }
  punch('2026-03-09', ['08:00', '12:00', '13:00', '17:00']);
  punch('2026-03-09', [null, null, null, '17:01']);
  has(day('2026-03-09'), { status: 'incomplete', balance_minutes: null, issues: ['repeated_log'] });
});

test('SPEC-003 CA-9: sem almoço previsto, entrada e saída bastam', () => {
  save(weekdays(1, 5, '08:00', '12:00', 0));
  punch('2026-03-02', ['08:00', null, null, '12:00']);
  has(day('2026-03-02'), { status: 'complete', balance_minutes: 0, issues: [] });
});

test('SPEC-003 CA-10: atraso só além da tolerância, que é configurável; o saldo usa os minutos reais', () => {
  save(weekdays(1, 5, '08:00', '12:00', 0));
  punch('2026-03-02', ['08:10', null, null, '12:00']);
  punch('2026-03-03', ['08:11', null, null, '12:00']);
  has(day('2026-03-02'), { late_minutes: 0, balance_minutes: -10 });
  has(day('2026-03-03'), { late_minutes: 11, balance_minutes: -11 });
  save(weekdays(1, 5, '08:00', '12:00', 0), { tolerance: 5 });
  assert.equal(day('2026-03-02').late_minutes, 10);
});

test('SPEC-003 CA-11: hoje não é falta nem incompleto, e o futuro não aparece', () => {
  save(everyDay);
  const date = today();
  has(day(date), { status: 'in_progress', balance_minutes: null });
  punch(date, ['00:00', null, null, null]);
  has(day(date), { status: 'in_progress', balance_minutes: null, issues: [] });
  assert.equal(rows(BIA, `SELECT 1 FROM attendance_days WHERE work_date > '${date}'`).length, 0);
});

test('SPEC-003 CA-12: sem jornada, mostra as horas e nenhum saldo', () => {
  punch('2026-03-02', ['08:00', '12:00', '13:00', '17:00']);
  has(day('2026-03-02'), { status: 'no_schedule', worked_minutes: 480, expected_minutes: null, balance_minutes: null });
  assert.equal(day('2026-03-03'), undefined);
});

test('SPEC-003 CA-13: batida às 22h de Brasília fica no mesmo dia', () => {
  save(weekdays(1, 5, '14:00', '22:00', 0));
  punch('2026-03-02', ['14:00', null, null, '22:00']);
  has(day('2026-03-02'), { status: 'complete', balance_minutes: 0, clock_out_local: '2026-03-02T22:00:00' });
  assert.equal(day('2026-03-03').status, 'absent');
});

test('SPEC-003 CA-14: desativar encerra a jornada sem mudar o histórico', () => {
  save(everyDay);
  const date = today();
  as(BIA, `UPDATE profiles SET active = false WHERE id = '${ANA}'`);
  assert.equal(day(date), undefined);
  assert.equal(day('2026-03-02').status, 'absent');
  denied(() => save(everyDay), /inativa/);
  // Reativar não ressuscita a jornada antiga.
  as(BIA, `UPDATE profiles SET active = true WHERE id = '${ANA}'`);
  assert.equal(day(date), undefined);
  save(everyDay, { start: date });
  assert.equal(day(date).status, 'in_progress');
});

test('SPEC-003 CA-14: se já bateu ponto hoje, o último dia ainda conta', () => {
  save(everyDay);
  const date = today();
  punch(date, ['00:00', null, null, null]);
  as(BIA, `UPDATE profiles SET active = false WHERE id = '${ANA}'`);
  assert.equal(day(date).status, 'in_progress');
  assert.equal(sql(`SELECT starts_on - ${TODAY} FROM work_schedules ORDER BY starts_on DESC LIMIT 1`), '1');
});

test('SPEC-003 CA-16: desligar o assistente não leva dados junto', () => {
  const count = (table, where) => Number(sql(`SELECT count(*) FROM ${table} WHERE ${where}`));
  // Em nome dele, como era antes da 015 (o gatilho novo não deixaria).
  sql(`ALTER TABLE justifications DISABLE TRIGGER USER;
       INSERT INTO justifications (worker_id, boss_id, absence_date, reason) VALUES ('${ANA}', '${JAIME}', '2026-03-03', 'médico');
       ALTER TABLE justifications ENABLE TRIGGER USER;`);
  denied(() => sql(migration('016')), /Rode a migration 015 antes/);
  sql(migration('015'));
  sql(`UPDATE profiles SET boss_id = '${JAIME}' WHERE id = '${EVA}'`);
  denied(() => sql(migration('016')), /Há funcionárias cadastradas/);
  assert.equal(count('auth.users', `id = '${JAIME}'`), 1);
  sql(`UPDATE profiles SET boss_id = '${CAIO}' WHERE id = '${EVA}'`);

  sql(migration('016'));
  sql(migration('016'));
  assert.equal(count('auth.users', `id = '${JAIME}'`), 0);
  assert.equal(count('profiles', 'true'), 4);
  assert.equal(count('justifications', `boss_id = '${BIA}'`), 1);
  assert.equal(count('pg_class', "relname LIKE 'jaime%' OR relname = 'boss_assistant_delegations'"), 0);
  assert.equal(count('pg_proc', "proname LIKE 'jaime%' OR proname = 'can_read_as_boss'"), 0);
  // O responsável continua vendo tudo, e o assistente, nada.
  save(weekdays(1, 5, '08:00', '17:00', 60));
  assert.equal(day('2026-03-03').status, 'justified');
  assert.equal(day('2026-03-03', { user: JAIME }), undefined);
});
