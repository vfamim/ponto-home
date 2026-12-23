-- Cenarios da migration 014 (conector so de leitura para responsaveis).
-- Roda depois de agent_mcp_bootstrap.sql e da migration 014 num Postgres
-- local. Qualquer falha aborta (ON_ERROR_STOP).
\set ON_ERROR_STOP on
\set QUIET on

-- Dois responsaveis: b1 com Maria e Ana; b2 com Joana. (A trigger cria os perfis.)
INSERT INTO auth.users (id, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-0000000000b1', '{"full_name":"Chefe 1","role":"boss"}'),
  ('00000000-0000-0000-0000-0000000000b2', '{"full_name":"Chefe 2","role":"boss"}'),
  ('00000000-0000-0000-0000-0000000000a1', '{"full_name":"Maria","role":"worker"}'),
  ('00000000-0000-0000-0000-0000000000a2', '{"full_name":"Joana","role":"worker"}'),
  ('00000000-0000-0000-0000-0000000000a3', '{"full_name":"Ana","role":"worker"}');
UPDATE public.profiles SET boss_id = '00000000-0000-0000-0000-0000000000b1', pin_code = '1111' WHERE id = '00000000-0000-0000-0000-0000000000a1';
UPDATE public.profiles SET boss_id = '00000000-0000-0000-0000-0000000000b1', pin_code = '3333' WHERE id = '00000000-0000-0000-0000-0000000000a3';
UPDATE public.profiles SET boss_id = '00000000-0000-0000-0000-0000000000b2', pin_code = '2222' WHERE id = '00000000-0000-0000-0000-0000000000a2';

-- Batidas em horario de Recife (UTC-3).
INSERT INTO public.time_logs (worker_id, boss_id, log_type, logged_at, qr_code_value, location_latitude, location_longitude, location_accuracy_meters)
SELECT w, b, t, (d || ' ' || h)::timestamp AT TIME ZONE 'America/Recife', 'Q', lat, -40.5, acc
FROM (VALUES
  -- Maria, 01/12: dia completo, 9h trabalhadas (7h-17h, almoco 1h) -> 60 min extra
  ('00000000-0000-0000-0000-0000000000a1'::uuid, '00000000-0000-0000-0000-0000000000b1'::uuid, 'clock_in',    '2026-12-01', '07:00', -9.39::float8, 10::float8),
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 'lunch_start', '2026-12-01', '12:00', -9.39, 10),
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 'lunch_end',   '2026-12-01', '13:00', -9.39, 10),
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 'clock_out',   '2026-12-01', '17:00', -9.39, 10),
  -- Maria, 02/12: sem saida, uma batida sem localizacao
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 'clock_in',    '2026-12-02', '07:10', NULL, NULL),
  -- Ana, 01/12: 7h trabalhadas, sem almoco, entrada repetida e localizacao imprecisa
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000b1', 'clock_in',    '2026-12-01', '08:00', -9.39, 500),
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000b1', 'clock_in',    '2026-12-01', '08:01', -9.39, 10),
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000b1', 'clock_out',   '2026-12-01', '15:00', -9.39, 10),
  -- Joana (outro responsavel), 01/12
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000b2', 'clock_in',    '2026-12-01', '06:00', -9.39, 10),
  -- Batida de 23h30 em Recife: ja e dia seguinte em UTC, mas conta no dia 03 local
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000b1', 'clock_in',    '2026-12-03', '23:30', -9.39, 10)
) AS v(w, b, t, d, h, lat, acc);
INSERT INTO public.justifications (worker_id, boss_id, absence_date, reason) VALUES
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '2026-12-03', 'consulta medica'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000b2', '2026-12-03', 'outro responsavel');

CREATE TEMP TABLE t (name TEXT PRIMARY KEY, val TEXT);
GRANT ALL ON t TO authenticated, anon, service_role;

CREATE OR REPLACE FUNCTION pg_temp.expect_error(sql TEXT, fragment TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE sql;
  RAISE EXCEPTION 'esperava erro com "%", mas passou: %', fragment, sql;
EXCEPTION WHEN OTHERS THEN
  IF position(fragment IN SQLERRM) = 0 THEN
    RAISE EXCEPTION 'erro errado para %: % (esperava "%")', sql, SQLERRM, fragment;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.check(cond BOOLEAN, msg TEXT, detail JSONB DEFAULT NULL) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION '% %', msg, COALESCE(detail::text, ''); END IF;
END $$;

-- 1) Chefe 1 gera a propria chave pelo app; nao gera para outro.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
INSERT INTO t SELECT 'tok1', public.create_agent_token('Muse do Chefe 1');
SELECT pg_temp.expect_error($q$SELECT public.create_agent_token('x', '00000000-0000-0000-0000-0000000000b2')$q$, 'si mesmo');
-- Funcionaria logada (se um dia logar) nao gera chave.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
SELECT pg_temp.expect_error($q$SELECT public.create_agent_token('x')$q$, 'Responsavel nao encontrado');
RESET ROLE;

-- 2) Administrador gera a chave do Chefe 2 (SQL Editor / service_role).
SELECT set_config('request.jwt.claim.sub', '', false);
SET ROLE service_role;
INSERT INTO t SELECT 'tok2', public.create_agent_token('Muse do Chefe 2', '00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.expect_error($q$SELECT public.create_agent_token('x', '00000000-0000-0000-0000-0000000000a1')$q$, 'Responsavel nao encontrado');
RESET ROLE;

-- anon nao gera chave nem chama funcoes do agente; authenticated nao chama as do agente.
SET ROLE anon;
SELECT pg_temp.expect_error($q$SELECT public.create_agent_token('x', '00000000-0000-0000-0000-0000000000b1')$q$, 'permission denied');
SELECT pg_temp.expect_error($q$SELECT public.agent_whoami('x')$q$, 'permission denied');
RESET ROLE;
SET ROLE authenticated;
SELECT pg_temp.expect_error($q$SELECT public.agent_list_time_logs('x')$q$, 'permission denied');
SELECT pg_temp.expect_error($q$SELECT * FROM public.agent_workdays('00000000-0000-0000-0000-0000000000b1', NULL, '2026-12-01', '2026-12-31')$q$, 'permission denied');
RESET ROLE;

DO $$ DECLARE v TEXT; BEGIN
  SELECT val INTO v FROM t WHERE name = 'tok1';
  PERFORM pg_temp.check(v ~ '^ph_[0-9a-f]{64}$', 'formato da chave');
  PERFORM pg_temp.check(NOT EXISTS (SELECT 1 FROM public.agent_access_tokens WHERE token_hash = v), 'chave salva em texto puro');
END $$;
INSERT INTO t SELECT 'h1', encode(extensions.digest(val, 'sha256'), 'hex') FROM t WHERE name = 'tok1';
INSERT INTO t SELECT 'h2', encode(extensions.digest(val, 'sha256'), 'hex') FROM t WHERE name = 'tok2';

SET ROLE service_role;
-- 3) Chave invalida -> 28000
DO $$ BEGIN
  PERFORM public.agent_whoami(repeat('0', 64));
  RAISE EXCEPTION 'chave invalida passou';
EXCEPTION WHEN invalid_authorization_specification THEN NULL; END $$;

-- 4) Cada responsavel ve so as suas funcionarias.
DO $$ DECLARE r JSONB; BEGIN
  r := public.agent_whoami((SELECT val FROM t WHERE name = 'h1'));
  PERFORM pg_temp.check(r->>'responsavel' = 'Chefe 1', 'whoami', r);
  r := public.agent_list_workers((SELECT val FROM t WHERE name = 'h1'));
  PERFORM pg_temp.check(jsonb_array_length(r->'funcionarias') = 2, 'chefe 1 tem 2 funcionarias', r);
  PERFORM pg_temp.check(NOT (r::text LIKE '%Joana%'), 'chefe 1 viu a Joana', r);
  r := public.agent_list_workers((SELECT val FROM t WHERE name = 'h2'));
  PERFORM pg_temp.check(jsonb_array_length(r->'funcionarias') = 1 AND r::text LIKE '%Joana%', 'chefe 2', r);
END $$;
SELECT pg_temp.expect_error(
  format($q$SELECT public.agent_list_time_logs(%L, '00000000-0000-0000-0000-0000000000a2', '2026-12-01', '2026-12-31')$q$, (SELECT val FROM t WHERE name = 'h1')),
  'nao encontrada entre as suas');

-- 5) Marcacoes por periodo, no fuso de Recife.
DO $$ DECLARE r JSONB; BEGIN
  r := public.agent_list_time_logs((SELECT val FROM t WHERE name = 'h1'), NULL, '2026-12-01', '2026-12-01');
  PERFORM pg_temp.check(jsonb_array_length(r->'marcacoes') = 7, 'chefe 1 em 01/12 tem 7 batidas', r);
  PERFORM pg_temp.check(r->'marcacoes'->0->>'horario' = '2026-12-01 07:00', 'horario local', r);
  r := public.agent_list_time_logs((SELECT val FROM t WHERE name = 'h1'), '00000000-0000-0000-0000-0000000000a3', '2026-12-03', '2026-12-03');
  PERFORM pg_temp.check(jsonb_array_length(r->'marcacoes') = 1 AND r->'marcacoes'->0->>'horario' = '2026-12-03 23:30', 'batida das 23h30 no dia local', r);
END $$;

-- 6) Horas e extras.
DO $$ DECLARE r JSONB; maria JSONB; ana JSONB; BEGIN
  r := public.agent_hours_summary((SELECT val FROM t WHERE name = 'h1'), NULL, '2026-12-01', '2026-12-31', 480);
  SELECT x INTO maria FROM jsonb_array_elements(r->'funcionarias') x WHERE x->>'funcionaria' = 'Maria';
  SELECT x INTO ana FROM jsonb_array_elements(r->'funcionarias') x WHERE x->>'funcionaria' = 'Ana';
  PERFORM pg_temp.check((maria->>'minutos_trabalhados')::int = 540, 'Maria 540 min', maria);
  PERFORM pg_temp.check((maria->>'minutos_extras')::int = 60, 'Maria 60 extra', maria);
  PERFORM pg_temp.check((maria->>'dias_com_batida')::int = 2 AND (maria->>'dias_com_horas_calculadas')::int = 1, 'Maria dias', maria);
  PERFORM pg_temp.check((ana->>'minutos_trabalhados')::int = 420 AND (ana->>'minutos_extras')::int = 0, 'Ana 420 min', ana);
  PERFORM pg_temp.check((ana->>'minutos_abaixo_da_jornada')::int = 60, 'Ana 60 abaixo', ana);
  r := public.agent_hours_summary((SELECT val FROM t WHERE name = 'h1'), NULL, '2026-12-01', '2026-12-31', 420);
  SELECT x INTO ana FROM jsonb_array_elements(r->'funcionarias') x WHERE x->>'funcionaria' = 'Ana';
  PERFORM pg_temp.check((ana->>'minutos_extras')::int = 0 AND (ana->>'minutos_abaixo_da_jornada')::int = 0, 'Ana jornada 420', ana);
END $$;
SELECT pg_temp.expect_error(
  format($q$SELECT public.agent_hours_summary(%L, NULL, '2026-12-01', '2026-12-31', 5000)$q$, (SELECT val FROM t WHERE name = 'h1')),
  'Jornada diaria');
SELECT pg_temp.expect_error(
  format($q$SELECT public.agent_hours_summary(%L, NULL, '2026-01-01', '2026-12-31')$q$, (SELECT val FROM t WHERE name = 'h1')),
  'Periodo maximo');
SELECT pg_temp.expect_error(
  format($q$SELECT public.agent_list_time_logs(%L, NULL, '2026-12-31', '2026-12-01')$q$, (SELECT val FROM t WHERE name = 'h1')),
  'antes da inicial');

-- 7) Inconsistencias e faltas justificadas, so do proprio responsavel.
DO $$ DECLARE r JSONB; BEGIN
  r := public.agent_inconsistencies((SELECT val FROM t WHERE name = 'h1'), NULL, '2026-12-01', '2026-12-03');
  PERFORM pg_temp.check(r::text LIKE '%sem saida%', 'sem saida', r);
  PERFORM pg_temp.check(r::text LIKE '%batida sem localizacao%', 'sem localizacao', r);
  PERFORM pg_temp.check(r::text LIKE '%batida repetida%', 'repetida', r);
  PERFORM pg_temp.check(r::text LIKE '%localizacao imprecisa%', 'imprecisa', r);
  PERFORM pg_temp.check(jsonb_array_length(r->'faltas_justificadas') = 1 AND r::text LIKE '%consulta medica%', 'justificativa', r);
  PERFORM pg_temp.check(NOT (r::text LIKE '%outro responsavel%') AND NOT (r::text LIKE '%Joana%'), 'vazou do chefe 2', r);
  -- Maria 01/12 estava completa: nao pode aparecer nesse dia.
  PERFORM pg_temp.check(NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(r->'inconsistencias') x
    WHERE x->>'funcionaria' = 'Maria' AND x->>'dia' = '2026-12-01'), 'dia completo marcado', r);
END $$;
RESET ROLE;

-- 8) Gerenciar funcionarias pelo conector.
SET ROLE service_role;
DO $$ DECLARE r JSONB; n INT; BEGIN
  -- Cadastro com PIN gerado pelo sistema.
  r := public.agent_create_worker((SELECT val FROM t WHERE name = 'h1'), '  Priscila  ', NULL, '(87) 99999-0000');
  PERFORM pg_temp.check(r->>'nome' = 'Priscila' AND (r->>'pin') ~ '^\d{4}$' AND (r->>'pin_gerado_pelo_sistema')::boolean, 'cadastro com PIN gerado', r);
  PERFORM pg_temp.check(r->>'pin' NOT IN ('1111', '2222', '3333'), 'PIN gerado repetiu', r);
  PERFORM pg_temp.check(EXISTS (SELECT 1 FROM public.profiles WHERE id = (r->>'funcionaria_id')::uuid
    AND role = 'worker' AND boss_id = '00000000-0000-0000-0000-0000000000b1' AND active AND phone = '(87) 99999-0000'), 'perfil criado', r);
  INSERT INTO t VALUES ('priscila', r->>'funcionaria_id');
  -- Cadastro com PIN escolhido.
  r := public.agent_create_worker((SELECT val FROM t WHERE name = 'h1'), 'Monica', '4444');
  PERFORM pg_temp.check(r->>'pin' = '4444' AND NOT (r->>'pin_gerado_pelo_sistema')::boolean, 'PIN escolhido', r);
  -- Aparece na lista do chefe 1, nao na do chefe 2.
  r := public.agent_list_workers((SELECT val FROM t WHERE name = 'h1'));
  PERFORM pg_temp.check(jsonb_array_length(r->'funcionarias') = 4, 'chefe 1 agora tem 4', r);
  r := public.agent_list_workers((SELECT val FROM t WHERE name = 'h2'));
  PERFORM pg_temp.check(jsonb_array_length(r->'funcionarias') = 1, 'chefe 2 continua com 1', r);
END $$;
SELECT pg_temp.expect_error(format($q$SELECT public.agent_create_worker(%L, 'Outra', '2222')$q$, (SELECT val FROM t WHERE name = 'h1')), 'PIN indisponivel');
SELECT pg_temp.expect_error(format($q$SELECT public.agent_create_worker(%L, 'Outra', '12a4')$q$, (SELECT val FROM t WHERE name = 'h1')), '4 digitos');
SELECT pg_temp.expect_error(format($q$SELECT public.agent_create_worker(%L, 'priscila')$q$, (SELECT val FROM t WHERE name = 'h1')), 'Ja existe');
SELECT pg_temp.expect_error(format($q$SELECT public.agent_create_worker(%L, 'X')$q$, (SELECT val FROM t WHERE name = 'h1')), 'entre 2 e 100');
SELECT pg_temp.expect_error(format($q$SELECT public.agent_create_worker(%L, 'Fulana', NULL, 'abc')$q$, (SELECT val FROM t WHERE name = 'h1')), 'Telefone invalido');
-- Chefe 2 nao desativa funcionaria do chefe 1.
SELECT pg_temp.expect_error(format($q$SELECT public.agent_set_worker_active(%L, %L, false)$q$, (SELECT val FROM t WHERE name = 'h2'), (SELECT val FROM t WHERE name = 'priscila')), 'nao encontrada entre as suas');
DO $$ DECLARE r JSONB; BEGIN
  r := public.agent_set_worker_active((SELECT val FROM t WHERE name = 'h1'), (SELECT val FROM t WHERE name = 'priscila')::uuid, false);
  PERFORM pg_temp.check(NOT (r->>'ativa')::boolean, 'desativou', r);
  PERFORM pg_temp.check(NOT (SELECT active FROM public.profiles WHERE id = (SELECT val FROM t WHERE name = 'priscila')::uuid), 'perfil inativo');
  r := public.agent_set_worker_active((SELECT val FROM t WHERE name = 'h1'), (SELECT val FROM t WHERE name = 'priscila')::uuid, true);
  PERFORM pg_temp.check((r->>'ativa')::boolean, 'reativou', r);
END $$;
-- Reativar com PIN que passou para outra pessoa e bloqueado.
DO $$ DECLARE r JSONB; BEGIN
  PERFORM public.agent_set_worker_active((SELECT val FROM t WHERE name = 'h1'), '00000000-0000-0000-0000-0000000000a1', false);
  r := public.agent_create_worker((SELECT val FROM t WHERE name = 'h1'), 'Nova', '1111');
  PERFORM pg_temp.check(r->>'pin' = '1111', 'PIN liberado pela desativada', r);
END $$;
SELECT pg_temp.expect_error(format($q$SELECT public.agent_set_worker_active(%L, '00000000-0000-0000-0000-0000000000a1', true)$q$, (SELECT val FROM t WHERE name = 'h1')), 'outra pessoa');
RESET ROLE;
-- Chave so de consulta nao gerencia.
INSERT INTO t SELECT 'tok3', public.create_agent_token('so consulta', '00000000-0000-0000-0000-0000000000b1', false);
INSERT INTO t SELECT 'h3', encode(extensions.digest(val, 'sha256'), 'hex') FROM t WHERE name = 'tok3';
SET ROLE service_role;
SELECT pg_temp.expect_error(format($q$SELECT public.agent_create_worker(%L, 'Fulana')$q$, (SELECT val FROM t WHERE name = 'h3')), 'so permite consultas');
DO $$ DECLARE r JSONB; BEGIN
  r := public.agent_whoami((SELECT val FROM t WHERE name = 'h3'));
  PERFORM pg_temp.check(NOT (r->>'pode_gerenciar')::boolean, 'whoami so consulta', r);
  r := public.agent_whoami((SELECT val FROM t WHERE name = 'h1'));
  PERFORM pg_temp.check((r->>'pode_gerenciar')::boolean, 'whoami gerencia', r);
END $$;
RESET ROLE;
SET ROLE authenticated;
SELECT pg_temp.expect_error($q$SELECT public.agent_create_worker('x', 'Fulana')$q$, 'permission denied');
RESET ROLE;

-- 9) last_used_at atualizado; revogar e desativar bloqueiam.
DO $$ BEGIN
  PERFORM pg_temp.check((SELECT last_used_at FROM public.agent_access_tokens WHERE label = 'Muse do Chefe 1') IS NOT NULL, 'last_used_at');
END $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
SELECT pg_temp.expect_error($q$SELECT public.revoke_agent_token((SELECT id FROM public.agent_access_tokens WHERE label = 'Muse do Chefe 1'))$q$, 'nao encontrada');
-- RLS: chefe 2 so ve a propria chave.
DO $$ BEGIN
  PERFORM pg_temp.check((SELECT count(*) FROM public.agent_access_tokens) = 1, 'RLS tokens');
END $$;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
SELECT public.revoke_agent_token(id) FROM public.agent_access_tokens WHERE label = 'Muse do Chefe 1';
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
SET ROLE service_role;
SELECT pg_temp.expect_error(format($q$SELECT public.agent_whoami(%L)$q$, (SELECT val FROM t WHERE name = 'h1')), 'invalida ou revogada');
RESET ROLE;
UPDATE public.profiles SET active = FALSE WHERE id = '00000000-0000-0000-0000-0000000000b2';
SET ROLE service_role;
SELECT pg_temp.expect_error(format($q$SELECT public.agent_whoami(%L)$q$, (SELECT val FROM t WHERE name = 'h2')), 'invalida ou revogada');
RESET ROLE;

-- 10) Nenhuma funcao do agente altera time_logs.
DO $$ BEGIN
  PERFORM pg_temp.check((SELECT count(*) FROM public.time_logs) = 10, 'time_logs mudou');
END $$;

\echo 'agent_mcp_test: todos os cenarios passaram'
