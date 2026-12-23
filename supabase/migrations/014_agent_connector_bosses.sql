-- Migration 014: conector de IA (MCP/API) para os responsaveis
--
-- Cada responsavel ("boss") gera uma chave pessoal e a liga no agente de IA
-- dele (ex.: Muse). Com ela, o agente:
--   * le as marcacoes, horas e inconsistencias das funcionarias daquele
--     responsavel (escopo equipe:ler);
--   * cadastra, desativa e reativa funcionarias desse mesmo responsavel
--     (escopo equipe:gerenciar).
-- Nada aqui grava, edita ou apaga batidas: as funcionarias continuam
-- batendo o ponto no app.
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
  scopes TEXT[] NOT NULL DEFAULT ARRAY['equipe:ler', 'equipe:gerenciar']
    CHECK (scopes <@ ARRAY['equipe:ler', 'equipe:gerenciar'] AND 'equipe:ler' = ANY (scopes)),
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
  input_boss_id UUID DEFAULT NULL,
  input_can_manage BOOLEAN DEFAULT TRUE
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

  INSERT INTO public.agent_access_tokens (boss_id, token_hash, label, scopes)
  VALUES (
    v_boss_id, encode(digest(v_token, 'sha256'), 'hex'), input_label,
    CASE WHEN COALESCE(input_can_manage, TRUE)
         THEN ARRAY['equipe:ler', 'equipe:gerenciar'] ELSE ARRAY['equipe:ler'] END
  );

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

REVOKE ALL ON FUNCTION public.create_agent_token(TEXT, UUID, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_agent_token(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_agent_token(TEXT, UUID, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.revoke_agent_token(UUID) TO authenticated, service_role;

-- ============================================
-- Uso interno: identificar o responsavel pela chave
-- ============================================
CREATE OR REPLACE FUNCTION public.agent_resolve_boss(input_token_hash TEXT)
RETURNS TABLE(boss_id UUID, full_name TEXT, scopes TEXT[])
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
  RETURNING p.id, p.full_name, t.scopes;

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
    'pode_gerenciar', 'equipe:gerenciar' = ANY (v_boss.scopes),
    'acesso', CASE WHEN 'equipe:gerenciar' = ANY (v_boss.scopes)
                   THEN 'consultar e cadastrar ou desativar as proprias funcionarias'
                   ELSE 'somente consulta' END,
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

-- ============================================
-- Gerenciar funcionarias (escopo equipe:gerenciar). Nunca toca em batidas.
-- ============================================
CREATE OR REPLACE FUNCTION public.agent_require_manage(input_token_hash TEXT)
RETURNS TABLE(boss_id UUID, full_name TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_boss RECORD;
BEGIN
  SELECT * INTO v_boss FROM public.agent_resolve_boss(input_token_hash);
  IF NOT ('equipe:gerenciar' = ANY (v_boss.scopes)) THEN
    RAISE EXCEPTION 'Esta chave so permite consultas' USING ERRCODE = '22023';
  END IF;
  boss_id := v_boss.boss_id;
  full_name := v_boss.full_name;
  RETURN NEXT;
END;
$$;

-- O PIN identifica a funcionaria no app, entao nao pode repetir entre as ativas.
CREATE OR REPLACE FUNCTION public.agent_pin_in_use(input_pin TEXT, input_except UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE role = 'worker' AND active = TRUE AND pin_code = input_pin
      AND (input_except IS NULL OR id <> input_except)
  );
$$;

CREATE OR REPLACE FUNCTION public.agent_create_worker(
  input_token_hash TEXT,
  input_full_name TEXT,
  input_pin_code TEXT DEFAULT NULL,
  input_phone TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_boss RECORD;
  v_name TEXT := btrim(COALESCE(input_full_name, ''));
  v_pin TEXT := NULLIF(btrim(COALESCE(input_pin_code, '')), '');
  v_phone TEXT := NULLIF(btrim(COALESCE(input_phone, '')), '');
  v_worker_id UUID := gen_random_uuid();
  v_generated BOOLEAN := FALSE;
  v_try INT := 0;
BEGIN
  SELECT * INTO v_boss FROM public.agent_require_manage(input_token_hash);

  IF length(v_name) < 2 OR length(v_name) > 100 THEN
    RAISE EXCEPTION 'Nome deve ter entre 2 e 100 caracteres' USING ERRCODE = '22023';
  END IF;
  IF v_phone IS NOT NULL AND v_phone !~ '^\+?[0-9 ()-]{8,20}$' THEN
    RAISE EXCEPTION 'Telefone invalido' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.profiles
      WHERE boss_id = v_boss.boss_id AND role = 'worker' AND active = TRUE) >= 20 THEN
    RAISE EXCEPTION 'Limite de 20 funcionarias ativas por responsavel' USING ERRCODE = '22023';
  END IF;

  -- Evita cadastro duplicado por repeticao do agente.
  IF EXISTS (SELECT 1 FROM public.profiles
             WHERE boss_id = v_boss.boss_id AND role = 'worker' AND active = TRUE
               AND lower(full_name) = lower(v_name)) THEN
    RAISE EXCEPTION 'Ja existe uma funcionaria ativa com esse nome' USING ERRCODE = '22023';
  END IF;

  IF v_pin IS NOT NULL THEN
    IF v_pin !~ '^\d{4}$' THEN
      RAISE EXCEPTION 'O PIN deve ter exatamente 4 digitos' USING ERRCODE = '22023';
    END IF;
    IF public.agent_pin_in_use(v_pin, NULL) THEN
      RAISE EXCEPTION 'PIN indisponivel, escolha outro ou deixe o sistema gerar' USING ERRCODE = '22023';
    END IF;
  ELSE
    LOOP
      v_try := v_try + 1;
      v_pin := lpad((floor(random() * 10000))::int::text, 4, '0');
      EXIT WHEN NOT public.agent_pin_in_use(v_pin, NULL);
      IF v_try >= 200 THEN
        RAISE EXCEPTION 'Nao foi possivel gerar um PIN livre' USING ERRCODE = '22023';
      END IF;
    END LOOP;
    v_generated := TRUE;
  END IF;

  -- Mesmo caminho de create_worker_profile (migration 012): usuario interno
  -- com e-mail falso e senha aleatoria; a trigger handle_new_user cria o perfil.
  INSERT INTO auth.users (
    id, instance_id, email, encrypted_password, email_confirmed_at,
    raw_user_meta_data, role, aud, created_at, updated_at
  ) VALUES (
    v_worker_id,
    '00000000-0000-0000-0000-000000000000',
    'worker_' || replace(v_worker_id::text, '-', '') || '@ponto-home.internal',
    crypt(gen_random_uuid()::text, gen_salt('bf')),
    now(),
    jsonb_build_object('full_name', v_name, 'role', 'worker'),
    'authenticated', 'authenticated', now(), now()
  );

  UPDATE public.profiles
  SET boss_id = v_boss.boss_id, pin_code = v_pin, phone = v_phone, active = TRUE,
      full_name = v_name, role = 'worker', updated_at = now()
  WHERE id = v_worker_id;

  RETURN jsonb_build_object(
    'funcionaria_id', v_worker_id,
    'nome', v_name,
    'pin', v_pin,
    'pin_gerado_pelo_sistema', v_generated,
    'aviso', 'Passe o PIN so para a propria funcionaria; com ele ela bate o ponto no app.'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_set_worker_active(
  input_token_hash TEXT,
  input_worker_id UUID,
  input_active BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_boss RECORD;
  v_worker RECORD;
BEGIN
  SELECT * INTO v_boss FROM public.agent_require_manage(input_token_hash);
  IF input_active IS NULL THEN
    RAISE EXCEPTION 'Informe ativa = true ou false' USING ERRCODE = '22023';
  END IF;

  SELECT p.id, p.full_name, p.pin_code, p.active INTO v_worker
  FROM public.profiles p
  WHERE p.id = input_worker_id AND p.boss_id = v_boss.boss_id AND p.role = 'worker';
  IF v_worker.id IS NULL THEN
    RAISE EXCEPTION 'Funcionaria nao encontrada entre as suas' USING ERRCODE = '22023';
  END IF;

  IF input_active AND NOT v_worker.active AND public.agent_pin_in_use(v_worker.pin_code, v_worker.id) THEN
    RAISE EXCEPTION 'O PIN dela foi passado para outra pessoa; cadastre de novo com outro PIN' USING ERRCODE = '22023';
  END IF;

  UPDATE public.profiles SET active = input_active, updated_at = now() WHERE id = v_worker.id;

  RETURN jsonb_build_object(
    'funcionaria_id', v_worker.id,
    'nome', v_worker.full_name,
    'ativa', input_active,
    'observacao', 'As batidas antigas continuam guardadas e aparecem nas consultas.'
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
REVOKE ALL ON FUNCTION public.agent_require_manage(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.agent_pin_in_use(TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.agent_create_worker(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.agent_set_worker_active(TEXT, UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.agent_whoami(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.agent_list_workers(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.agent_list_time_logs(TEXT, UUID, DATE, DATE) TO service_role;
GRANT EXECUTE ON FUNCTION public.agent_hours_summary(TEXT, UUID, DATE, DATE, INT) TO service_role;
GRANT EXECUTE ON FUNCTION public.agent_inconsistencies(TEXT, UUID, DATE, DATE) TO service_role;
GRANT EXECUTE ON FUNCTION public.agent_create_worker(TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.agent_set_worker_active(TEXT, UUID, BOOLEAN) TO service_role;
