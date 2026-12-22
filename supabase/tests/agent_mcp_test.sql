-- Cenarios da migration 014. Roda depois de agent_mcp_bootstrap.sql e de
-- 014_agent_mcp_clock.sql num Postgres local. Qualquer falha aborta (ON_ERROR_STOP).
\set ON_ERROR_STOP on
\set QUIET on

INSERT INTO auth.users VALUES
  ('00000000-0000-0000-0000-0000000000b1'), ('00000000-0000-0000-0000-0000000000b2'),
  ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2');
INSERT INTO public.profiles (id, full_name, role, boss_id, active) VALUES
  ('00000000-0000-0000-0000-0000000000b1', 'Chefe 1', 'boss', NULL, TRUE),
  ('00000000-0000-0000-0000-0000000000b2', 'Chefe 2', 'boss', NULL, TRUE),
  ('00000000-0000-0000-0000-0000000000a1', 'Maria', 'worker', '00000000-0000-0000-0000-0000000000b1', TRUE),
  ('00000000-0000-0000-0000-0000000000a2', 'Joana', 'worker', '00000000-0000-0000-0000-0000000000b2', TRUE);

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

-- 1) Chefe 1 gera a chave da Maria; Chefe 2 nao consegue.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
INSERT INTO t SELECT 'tok', public.create_agent_token('00000000-0000-0000-0000-0000000000a1', 'WhatsApp da Maria');
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
SELECT pg_temp.expect_error($q$SELECT public.create_agent_token('00000000-0000-0000-0000-0000000000a1')$q$, 'nao encontrado');
RESET ROLE;

DO $$ DECLARE v TEXT; BEGIN
  SELECT val INTO v FROM t WHERE name = 'tok';
  IF v !~ '^ph_[0-9a-f]{64}$' THEN RAISE EXCEPTION 'formato da chave: %', v; END IF;
  IF EXISTS (SELECT 1 FROM public.agent_access_tokens WHERE token_hash = v) THEN
    RAISE EXCEPTION 'chave salva em texto puro';
  END IF;
END $$;
INSERT INTO t SELECT 'hash', encode(extensions.digest(val, 'sha256'), 'hex') FROM t WHERE name = 'tok';

-- 2) Funcoes agent_* nao sao chamaveis por anon/authenticated.
SET ROLE anon;
SELECT pg_temp.expect_error($q$SELECT public.agent_whoami('x')$q$, 'permission denied');
RESET ROLE;
SET ROLE authenticated;
SELECT pg_temp.expect_error($q$SELECT public.agent_register_time_log('x','clock_in','Q')$q$, 'permission denied');
RESET ROLE;

SET ROLE service_role;
-- 3) Chave invalida -> 28000
DO $$ BEGIN
  PERFORM public.agent_whoami(repeat('0', 64));
  RAISE EXCEPTION 'chave invalida passou';
EXCEPTION WHEN invalid_authorization_specification THEN NULL; END $$;

-- 4) whoami
DO $$ DECLARE r JSONB; BEGIN
  r := public.agent_whoami((SELECT val FROM t WHERE name = 'hash'));
  IF r->>'worker_name' <> 'Maria' THEN RAISE EXCEPTION 'whoami: %', r; END IF;
END $$;

-- 5) Sem casas cadastradas: vale o QR global; QR errado e recusado.
DO $$ DECLARE r JSONB; BEGIN
  r := public.agent_register_time_log((SELECT val FROM t WHERE name = 'hash'), 'clock_in', 'PONTO_KITCHEN_2026');
  IF (r->>'flagged')::boolean IS NOT TRUE OR NOT (r->'flag_reasons' ? 'no_location') THEN
    RAISE EXCEPTION 'sem localizacao deveria marcar: %', r;
  END IF;
  IF (r->'flag_reasons' ? 'out_of_sequence') THEN RAISE EXCEPTION 'primeira entrada nao e fora de sequencia: %', r; END IF;
END $$;
SELECT pg_temp.expect_error(
  format($q$SELECT public.agent_register_time_log(%L, 'clock_out', 'OUTRO')$q$, (SELECT val FROM t WHERE name = 'hash')),
  'QR Code nao reconhecido');

-- 6) Repetir a mesma batida em 2 minutos devolve a mesma.
DO $$ DECLARE r JSONB; n INT; BEGIN
  r := public.agent_register_time_log((SELECT val FROM t WHERE name = 'hash'), 'clock_in', 'PONTO_KITCHEN_2026');
  IF (r->>'duplicate')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'deveria ser duplicada: %', r; END IF;
  SELECT count(*) INTO n FROM public.time_logs WHERE log_source = 'agent';
  IF n <> 1 THEN RAISE EXCEPTION 'esperava 1 batida, achei %', n; END IF;
END $$;
RESET ROLE;

-- 7) Chefe 1 cadastra a casa com localizacao e raio de 100 m.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
INSERT INTO public.clock_sites (boss_id, name, qr_code_value, latitude, longitude, radius_meters)
VALUES ('00000000-0000-0000-0000-0000000000b1', 'Casa da vovo', 'CASA_VOVO_01', -9.3891, -40.5030, 100);
-- RLS: chefe 2 nao ve a casa nem a chave
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.clock_sites) THEN RAISE EXCEPTION 'RLS clock_sites vazou'; END IF;
  IF EXISTS (SELECT 1 FROM public.agent_access_tokens) THEN RAISE EXCEPTION 'RLS tokens vazou'; END IF;
END $$;
SELECT pg_temp.expect_error($q$INSERT INTO public.clock_sites (boss_id, name, qr_code_value) VALUES ('00000000-0000-0000-0000-0000000000b1', 'x', 'y')$q$, 'row-level security');
RESET ROLE;

-- A primeira entrada fica 10 minutos no passado, fora da janela de repeticao.
UPDATE public.time_logs SET logged_at = now() - interval '10 minutes';

SET ROLE service_role;
-- 8) Com casa cadastrada, o QR global deixa de valer.
SELECT pg_temp.expect_error(
  format($q$SELECT public.agent_register_time_log(%L, 'lunch_start', 'PONTO_KITCHEN_2026', -9.3891, -40.5030, 10)$q$, (SELECT val FROM t WHERE name = 'hash')),
  'QR Code nao reconhecido');

-- 9) Dentro do raio, precisao boa, sequencia certa: nao marca.
DO $$ DECLARE r JSONB; BEGIN
  r := public.agent_register_time_log((SELECT val FROM t WHERE name = 'hash'), 'lunch_start', 'CASA_VOVO_01',
       -9.3893, -40.5031, 15, now(), 'almoco');
  IF (r->>'flagged')::boolean THEN RAISE EXCEPTION 'nao deveria marcar: %', r; END IF;
  IF r->>'site_name' <> 'Casa da vovo' THEN RAISE EXCEPTION 'casa: %', r; END IF;
END $$;

-- 10) Longe (~2 km) e fora de sequencia (clock_in apos lunch_start): marca os dois, nao bloqueia.
DO $$ DECLARE r JSONB; BEGIN
  r := public.agent_register_time_log((SELECT val FROM t WHERE name = 'hash'), 'clock_in', 'CASA_VOVO_01',
       -9.4071, -40.5030, 15);
  IF NOT (r->'flag_reasons' ? 'outside_radius') OR NOT (r->'flag_reasons' ? 'out_of_sequence') THEN
    RAISE EXCEPTION 'esperava outside_radius e out_of_sequence: %', r;
  END IF;
END $$;

-- 11) Precisao ruim e localizacao velha.
DO $$ DECLARE r JSONB; BEGIN
  r := public.agent_register_time_log((SELECT val FROM t WHERE name = 'hash'), 'clock_out', 'CASA_VOVO_01',
       -9.3891, -40.5030, 500, now() - interval '1 hour');
  IF NOT (r->'flag_reasons' ? 'low_accuracy') OR NOT (r->'flag_reasons' ? 'stale_location') THEN
    RAISE EXCEPTION 'esperava low_accuracy e stale_location: %', r;
  END IF;
END $$;

-- 12) Entradas invalidas.
SELECT pg_temp.expect_error(
  format($q$SELECT public.agent_register_time_log(%L, 'entrada', 'CASA_VOVO_01')$q$, (SELECT val FROM t WHERE name = 'hash')),
  'Tipo de batida invalido');
SELECT pg_temp.expect_error(
  format($q$SELECT public.agent_register_time_log(%L, 'lunch_end', 'CASA_VOVO_01', -9.3, NULL)$q$, (SELECT val FROM t WHERE name = 'hash')),
  'latitude e longitude juntas');

-- 13) Listar so as proprias batidas de hoje.
DO $$ DECLARE r JSONB; BEGIN
  r := public.agent_list_time_logs((SELECT val FROM t WHERE name = 'hash'));
  IF jsonb_array_length(r->'logs') <> 4 THEN RAISE EXCEPTION 'esperava 4 batidas: %', r; END IF;
END $$;
SELECT pg_temp.expect_error(
  format($q$SELECT public.agent_list_time_logs(%L, '2026-01-01', '2026-03-01')$q$, (SELECT val FROM t WHERE name = 'hash')),
  'Periodo maximo');

-- 14) As batidas entram com origem agent, sem foto, e o last_used_at e atualizado.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.time_logs WHERE log_source <> 'agent' OR photo_skipped_reason <> 'agent_mcp') THEN
    RAISE EXCEPTION 'origem ou foto errada';
  END IF;
  IF (SELECT last_used_at FROM public.agent_access_tokens LIMIT 1) IS NULL THEN RAISE EXCEPTION 'last_used_at'; END IF;
END $$;
RESET ROLE;

-- 15) Revogar: chefe revoga e a chave para de funcionar. Desativar o funcionario tambem.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
SELECT pg_temp.expect_error($q$SELECT public.revoke_agent_token((SELECT id FROM public.agent_access_tokens LIMIT 1))$q$, 'nao encontrada');
RESET ROLE;
UPDATE public.profiles SET active = FALSE WHERE id = '00000000-0000-0000-0000-0000000000a1';
SET ROLE service_role;
SELECT pg_temp.expect_error(format($q$SELECT public.agent_whoami(%L)$q$, (SELECT val FROM t WHERE name = 'hash')), 'invalida ou revogada');
RESET ROLE;
UPDATE public.profiles SET active = TRUE WHERE id = '00000000-0000-0000-0000-0000000000a1';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
SELECT public.revoke_agent_token(id) FROM public.agent_access_tokens;
RESET ROLE;
SET ROLE service_role;
SELECT pg_temp.expect_error(format($q$SELECT public.agent_whoami(%L)$q$, (SELECT val FROM t WHERE name = 'hash')), 'invalida ou revogada');
RESET ROLE;

-- 16) distance_meters: 1 grau de latitude ~ 111 km
DO $$ BEGIN
  IF abs(public.distance_meters(0, 0, 1, 0) - 111195) > 50 THEN RAISE EXCEPTION 'haversine'; END IF;
END $$;

\echo 'agent_mcp_test: todos os cenarios passaram'
