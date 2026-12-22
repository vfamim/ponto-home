-- Migration 014: conector de IA (MCP/API) para os responsaveis, so leitura
--
-- Cada responsavel ("boss") gera uma chave pessoal e a liga no agente de IA
-- dele (ex.: Muse). Com ela, o agente so consegue LER as marcacoes, horas e
-- inconsistencias das funcionarias daquele responsavel. Nada aqui grava
-- batidas: as funcionarias continuam usando o app.
--   * O banco guarda so o hash SHA-256 da chave.
--   * As funcoes agent_* so podem ser chamadas pelo service_role (a edge
--     function ponto-mcp); anon e authenticated nao chamam.
--   * Fuso usado para "dia": America/Recife.

-- ============================================
-- agent_access_tokens: chave pessoal de cada responsavel
-- ============================================
CREATE TABLE IF NOT EXISTS public.agent_access_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  boss_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  scope TEXT NOT NULL DEFAULT 'equipe:ler' CHECK (scope IN ('equipe:ler')),
  label TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_agent_access_tokens_boss
  ON public.agent_access_tokens(boss_id);

ALTER TABLE public.agent_access_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Boss views own agent tokens" ON public.agent_access_tokens;
CREATE POLICY "Boss views own agent tokens"
  ON public.agent_access_tokens FOR SELECT
  TO authenticated
  USING (boss_id = auth.uid());

-- ============================================
-- Gerar a chave: o responsavel logado (pelo app) ou o administrador do
-- projeto (service_role, ex.: SQL Editor), informando o responsavel.
-- A chave aparece uma unica vez.
-- ============================================
CREATE OR REPLACE FUNCTION public.create_agent_token(
  input_label TEXT DEFAULT NULL,
  input_boss_id UUID DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_boss_id UUID;
  v_token TEXT;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    -- Pelo app: so para si mesmo.
    IF input_boss_id IS NOT NULL AND input_boss_id <> auth.uid() THEN
      RAISE EXCEPTION 'So e possivel gerar chave para si mesmo';
    END IF;
    v_boss_id := auth.uid();
  ELSIF current_setting('role') IN ('service_role', 'none') THEN
    -- service_role (API) ou sessao direta do administrador (SQL Editor).
    v_boss_id := input_boss_id;
  ELSE
    RAISE EXCEPTION 'Usuario nao autenticado';
  END IF;

  IF v_boss_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_boss_id AND role = 'boss' AND active = TRUE
  ) THEN
    RAISE EXCEPTION 'Responsavel nao encontrado';
  END IF;

  -- "ph_" + 64 caracteres hex. So o hash fica salvo.
  v_token := 'ph_' || encode(gen_random_bytes(32), 'hex');

  INSERT INTO public.agent_access_tokens (boss_id, token_hash, label)
  VALUES (v_boss_id, encode(digest(v_token, 'sha256'), 'hex'), input_label);

  RETURN v_token;
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_agent_token(input_token_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.agent_access_tokens
  SET revoked_at = now()
  WHERE id = input_token_id
    AND revoked_at IS NULL
    AND (boss_id = auth.uid()
         OR (auth.uid() IS NULL AND current_setting('role') IN ('service_role', 'none')));

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chave nao encontrada ou ja revogada';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.create_agent_token(TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_agent_token(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_agent_token(TEXT, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.revoke_agent_token(UUID) TO authenticated, service_role;

-- ============================================
-- Uso interno: identificar o responsavel pela chave
-- ============================================
CREATE OR REPLACE FUNCTION public.agent_resolve_boss(input_token_hash TEXT)
RETURNS TABLE(boss_id UUID, full_name TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  UPDATE public.agent_access_tokens t
  SET last_used_at = now()
  FROM public.profiles p
  WHERE t.token_hash = input_token_hash
    AND t.revoked_at IS NULL
    AND p.id = t.boss_id
    AND p.role = 'boss'
    AND p.active = TRUE
  RETURNING p.id, p.full_name;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chave de acesso invalida ou revogada' USING ERRCODE = '28000';
  END IF;
END;
$$;

-- Funcionarias do responsavel (todas, ou so uma, se informada).
CREATE OR REPLACE FUNCTION public.agent_boss_workers(input_boss_id UUID, input_worker_id UUID)
RETURNS TABLE(worker_id UUID, full_name TEXT, active BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT p.id, p.full_name, p.active
  FROM public.profiles p
  WHERE p.boss_id = input_boss_id
    AND p.role = 'worker'
    AND (input_worker_id IS NULL OR p.id = input_worker_id);

  IF input_worker_id IS NOT NULL AND NOT FOUND THEN
    RAISE EXCEPTION 'Funcionaria nao encontrada entre as suas' USING ERRCODE = '22023';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_check_period(input_from DATE, input_to DATE)
RETURNS VOID
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF input_to < input_from THEN
    RAISE EXCEPTION 'Data final antes da inicial' USING ERRCODE = '22023';
  END IF;
  IF input_to - input_from > 92 THEN
    RAISE EXCEPTION 'Periodo maximo de 93 dias' USING ERRCODE = '22023';
  END IF;
END;
$$;

-- Um dia de trabalho por funcionaria: batidas do dia e o calculo de horas.
-- Horas = ultima saida - primeira entrada - (volta do almoco - saida para o almoco).
CREATE OR REPLACE FUNCTION public.agent_workdays(
  input_boss_id UUID, input_worker_id UUID, input_from DATE, input_to DATE
)
RETURNS TABLE(
  worker_id UUID, full_name TEXT, dia DATE,
  entrada TIMESTAMPTZ, saida TIMESTAMPTZ, almoco_inicio TIMESTAMPTZ, almoco_fim TIMESTAMPTZ,
  n_entrada INT, n_saida INT, n_almoco_inicio INT, n_almoco_fim INT,
  sem_localizacao INT, localizacao_imprecisa INT,
  minutos_trabalhados INT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH w AS (
    SELECT * FROM public.agent_boss_workers(input_boss_id, input_worker_id)
  ), d AS (
    SELECT tl.worker_id,
           (tl.logged_at AT TIME ZONE 'America/Recife')::date AS dia,
           min(tl.logged_at) FILTER (WHERE tl.log_type = 'clock_in')    AS entrada,
           max(tl.logged_at) FILTER (WHERE tl.log_type = 'clock_out')   AS saida,
           min(tl.logged_at) FILTER (WHERE tl.log_type = 'lunch_start') AS almoco_inicio,
           max(tl.logged_at) FILTER (WHERE tl.log_type = 'lunch_end')   AS almoco_fim,
           count(*) FILTER (WHERE tl.log_type = 'clock_in')::int    AS n_entrada,
           count(*) FILTER (WHERE tl.log_type = 'clock_out')::int   AS n_saida,
           count(*) FILTER (WHERE tl.log_type = 'lunch_start')::int AS n_almoco_inicio,
           count(*) FILTER (WHERE tl.log_type = 'lunch_end')::int   AS n_almoco_fim,
           count(*) FILTER (WHERE tl.location_latitude IS NULL)::int AS sem_localizacao,
           count(*) FILTER (WHERE tl.location_accuracy_meters > 200)::int AS localizacao_imprecisa
    FROM public.time_logs tl
    JOIN w ON w.worker_id = tl.worker_id
    WHERE tl.boss_id = input_boss_id
      AND (tl.logged_at AT TIME ZONE 'America/Recife')::date BETWEEN input_from AND input_to
    GROUP BY 1, 2
  )
  SELECT d.worker_id, w.full_name, d.dia,
         d.entrada, d.saida, d.almoco_inicio, d.almoco_fim,
         d.n_entrada, d.n_saida, d.n_almoco_inicio, d.n_almoco_fim,
         d.sem_localizacao, d.localizacao_imprecisa,
         CASE
           WHEN d.entrada IS NULL OR d.saida IS NULL OR d.saida <= d.entrada THEN NULL
           ELSE (extract(epoch FROM (d.saida - d.entrada)) / 60
                 - CASE WHEN d.almoco_inicio IS NOT NULL AND d.almoco_fim IS NOT NULL
                             AND d.almoco_fim > d.almoco_inicio
                        THEN extract(epoch FROM (d.almoco_fim - d.almoco_inicio)) / 60
                        ELSE 0 END)::int
         END
  FROM d JOIN w ON w.worker_id = d.worker_id
  ORDER BY w.full_name, d.dia;
$$;

-- ============================================
-- Ferramentas do agente (so service_role)
-- ============================================
CREATE OR REPLACE FUNCTION public.agent_whoami(input_token_hash TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_boss RECORD;
BEGIN
  SELECT * INTO v_boss FROM public.agent_resolve_boss(input_token_hash);
  RETURN jsonb_build_object(
    'responsavel', v_boss.full_name,
    'acesso', 'somente leitura',
    'fuso', 'America/Recife'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_list_workers(input_token_hash TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_boss RECORD;
  v_list JSONB;
BEGIN
  SELECT * INTO v_boss FROM public.agent_resolve_boss(input_token_hash);
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'funcionaria_id', w.worker_id, 'nome', w.full_name, 'ativa', w.active
         ) ORDER BY w.full_name), '[]'::jsonb)
  INTO v_list
  FROM public.agent_boss_workers(v_boss.boss_id, NULL) w;
  RETURN jsonb_build_object('responsavel', v_boss.full_name, 'funcionarias', v_list);
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_list_time_logs(
  input_token_hash TEXT,
  input_worker_id UUID DEFAULT NULL,
  input_from DATE DEFAULT NULL,
  input_to DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_boss RECORD;
  v_today DATE := (now() AT TIME ZONE 'America/Recife')::date;
  v_from DATE := COALESCE(input_from, v_today);
  v_to DATE := COALESCE(input_to, v_from);
  v_logs JSONB;
BEGIN
  SELECT * INTO v_boss FROM public.agent_resolve_boss(input_token_hash);
  PERFORM public.agent_check_period(v_from, v_to);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'funcionaria', w.full_name,
           'tipo', tl.log_type,
           'horario', to_char(tl.logged_at AT TIME ZONE 'America/Recife', 'YYYY-MM-DD HH24:MI'),
           'origem', tl.log_source,
           'tem_localizacao', tl.location_latitude IS NOT NULL,
           'observacao', tl.notes
         ) ORDER BY tl.logged_at), '[]'::jsonb)
  INTO v_logs
  FROM public.time_logs tl
  JOIN public.agent_boss_workers(v_boss.boss_id, input_worker_id) w ON w.worker_id = tl.worker_id
  WHERE tl.boss_id = v_boss.boss_id
    AND (tl.logged_at AT TIME ZONE 'America/Recife')::date BETWEEN v_from AND v_to;

  RETURN jsonb_build_object('de', v_from, 'ate', v_to, 'fuso', 'America/Recife', 'marcacoes', v_logs);
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_hours_summary(
  input_token_hash TEXT,
  input_worker_id UUID DEFAULT NULL,
  input_from DATE DEFAULT NULL,
  input_to DATE DEFAULT NULL,
  input_daily_minutes INT DEFAULT 480
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_boss RECORD;
  v_today DATE := (now() AT TIME ZONE 'America/Recife')::date;
  v_from DATE := COALESCE(input_from, date_trunc('month', v_today)::date);
  v_to DATE := COALESCE(input_to, v_today);
  v_result JSONB;
BEGIN
  SELECT * INTO v_boss FROM public.agent_resolve_boss(input_token_hash);
  PERFORM public.agent_check_period(v_from, v_to);
  IF input_daily_minutes IS NULL OR input_daily_minutes NOT BETWEEN 60 AND 720 THEN
    RAISE EXCEPTION 'Jornada diaria deve ficar entre 60 e 720 minutos' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(jsonb_agg(x ORDER BY x->>'funcionaria'), '[]'::jsonb) INTO v_result
  FROM (
    SELECT jsonb_build_object(
      'funcionaria', wd.full_name,
      'dias_com_batida', count(*),
      'dias_com_horas_calculadas', count(wd.minutos_trabalhados),
      'minutos_trabalhados', COALESCE(sum(wd.minutos_trabalhados), 0),
      'minutos_extras', COALESCE(sum(GREATEST(wd.minutos_trabalhados - input_daily_minutes, 0)), 0),
      'minutos_abaixo_da_jornada', COALESCE(sum(GREATEST(input_daily_minutes - wd.minutos_trabalhados, 0)), 0),
      'dias', jsonb_agg(jsonb_build_object(
        'dia', wd.dia,
        'entrada', to_char(wd.entrada AT TIME ZONE 'America/Recife', 'HH24:MI'),
        'saida', to_char(wd.saida AT TIME ZONE 'America/Recife', 'HH24:MI'),
        'minutos_trabalhados', wd.minutos_trabalhados,
        'minutos_extras', GREATEST(wd.minutos_trabalhados - input_daily_minutes, 0)
      ) ORDER BY wd.dia)
    ) AS x
    FROM public.agent_workdays(v_boss.boss_id, input_worker_id, v_from, v_to) wd
    GROUP BY wd.worker_id, wd.full_name
  ) s;

  RETURN jsonb_build_object(
    'de', v_from, 'ate', v_to,
    'jornada_diaria_minutos', input_daily_minutes,
    'regra', 'horas do dia = ultima saida - primeira entrada - almoco; extra = o que passa da jornada diaria; dias sem entrada ou saida ficam sem calculo',
    'funcionarias', v_result
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_inconsistencies(
  input_token_hash TEXT,
  input_worker_id UUID DEFAULT NULL,
  input_from DATE DEFAULT NULL,
  input_to DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_boss RECORD;
  v_today DATE := (now() AT TIME ZONE 'America/Recife')::date;
  v_from DATE := COALESCE(input_from, v_today - 6);
  v_to DATE := COALESCE(input_to, v_today);
  v_items JSONB;
  v_justif JSONB;
BEGIN
  SELECT * INTO v_boss FROM public.agent_resolve_boss(input_token_hash);
  PERFORM public.agent_check_period(v_from, v_to);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'funcionaria', i.full_name, 'dia', i.dia, 'problemas', to_jsonb(i.problemas)
         ) ORDER BY i.dia, i.full_name), '[]'::jsonb)
  INTO v_items
  FROM (
    SELECT wd.full_name, wd.dia, array_remove(ARRAY[
      CASE WHEN wd.n_entrada = 0 THEN 'sem entrada' END,
      -- O dia de hoje ainda pode ter saida.
      CASE WHEN wd.n_saida = 0 AND wd.dia < v_today THEN 'sem saida' END,
      CASE WHEN wd.n_almoco_inicio > 0 AND wd.n_almoco_fim = 0 AND wd.dia < v_today THEN 'saiu para o almoco e nao voltou' END,
      CASE WHEN wd.n_almoco_fim > 0 AND wd.n_almoco_inicio = 0 THEN 'volta do almoco sem saida para o almoco' END,
      CASE WHEN wd.n_entrada > 1 OR wd.n_saida > 1 OR wd.n_almoco_inicio > 1 OR wd.n_almoco_fim > 1 THEN 'batida repetida' END,
      CASE WHEN wd.saida IS NOT NULL AND wd.entrada IS NOT NULL AND wd.saida <= wd.entrada THEN 'saida antes da entrada' END,
      CASE WHEN wd.sem_localizacao > 0 THEN 'batida sem localizacao' END,
      CASE WHEN wd.localizacao_imprecisa > 0 THEN 'localizacao imprecisa (mais de 200 m)' END
    ], NULL) AS problemas
    FROM public.agent_workdays(v_boss.boss_id, input_worker_id, v_from, v_to) wd
  ) i
  WHERE cardinality(i.problemas) > 0;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'funcionaria', w.full_name, 'dia', j.absence_date, 'motivo', j.reason
         ) ORDER BY j.absence_date), '[]'::jsonb)
  INTO v_justif
  FROM public.justifications j
  JOIN public.agent_boss_workers(v_boss.boss_id, input_worker_id) w ON w.worker_id = j.worker_id
  WHERE j.boss_id = v_boss.boss_id
    AND j.absence_date BETWEEN v_from AND v_to;

  RETURN jsonb_build_object(
    'de', v_from, 'ate', v_to,
    'inconsistencias', v_items,
    'faltas_justificadas', v_justif,
    'observacao', 'dias sem nenhuma batida nao aparecem aqui, porque o sistema ainda nao sabe a escala de cada funcionaria'
  );
END;
$$;

-- Fecha tudo e libera so para o service_role.
REVOKE ALL ON FUNCTION public.agent_resolve_boss(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.agent_boss_workers(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.agent_check_period(DATE, DATE) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.agent_workdays(UUID, UUID, DATE, DATE) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.agent_whoami(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.agent_list_workers(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.agent_list_time_logs(TEXT, UUID, DATE, DATE) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.agent_hours_summary(TEXT, UUID, DATE, DATE, INT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.agent_inconsistencies(TEXT, UUID, DATE, DATE) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.agent_whoami(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.agent_list_workers(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.agent_list_time_logs(TEXT, UUID, DATE, DATE) TO service_role;
GRANT EXECUTE ON FUNCTION public.agent_hours_summary(TEXT, UUID, DATE, DATE, INT) TO service_role;
GRANT EXECUTE ON FUNCTION public.agent_inconsistencies(TEXT, UUID, DATE, DATE) TO service_role;
