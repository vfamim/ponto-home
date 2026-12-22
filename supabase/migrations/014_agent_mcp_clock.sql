-- Migration 014: batida de ponto por agente de IA (conector MCP, ex.: Muse)
--
-- Ideia: o agente so repassa dados. Quem decide se a batida vale e o banco.
--   * Cada funcionario recebe uma chave pessoal (gerada pelo administrador).
--     O agente manda essa chave no cabecalho Authorization; ela identifica o
--     funcionario. O banco guarda so o hash SHA-256 da chave.
--   * Cada casa (clock_sites) tem o codigo do QR impresso e, se quiser,
--     latitude, longitude e raio. QR errado e recusado. Localizacao fora do
--     raio, ausente ou imprecisa, e sequencia estranha (ex.: duas entradas
--     seguidas) NAO bloqueiam: a batida entra marcada (flagged) para o
--     administrador revisar.
--   * As funcoes agent_* so podem ser chamadas pelo service_role (a edge
--     function ponto-mcp). Ninguem chama direto com a chave anonima.

-- ============================================
-- time_logs: origem 'agent' e marcacao de suspeita
-- ============================================
ALTER TABLE public.time_logs DROP CONSTRAINT IF EXISTS time_logs_log_source_check;
ALTER TABLE public.time_logs
  ADD CONSTRAINT time_logs_log_source_check
  CHECK (log_source IN ('app', 'manual', 'offline_sync', 'agent'));

ALTER TABLE public.time_logs
  ADD COLUMN IF NOT EXISTS flagged BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS flag_reasons TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS site_id UUID;

CREATE INDEX IF NOT EXISTS idx_time_logs_flagged
  ON public.time_logs(boss_id, logged_at)
  WHERE flagged = TRUE;

-- ============================================
-- clock_sites: as casas onde se bate o ponto
-- ============================================
CREATE TABLE IF NOT EXISTS public.clock_sites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  boss_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  qr_code_value TEXT NOT NULL,
  latitude DOUBLE PRECISION CHECK (latitude IS NULL OR (latitude BETWEEN -90 AND 90)),
  longitude DOUBLE PRECISION CHECK (longitude IS NULL OR (longitude BETWEEN -180 AND 180)),
  radius_meters INTEGER NOT NULL DEFAULT 150 CHECK (radius_meters BETWEEN 10 AND 5000),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT clock_sites_lat_lng_together
    CHECK ((latitude IS NULL) = (longitude IS NULL)),
  CONSTRAINT clock_sites_boss_qr_unique UNIQUE (boss_id, qr_code_value)
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'time_logs_site_id_fkey'
      AND conrelid = 'public.time_logs'::regclass
  ) THEN
    ALTER TABLE public.time_logs
      ADD CONSTRAINT time_logs_site_id_fkey
      FOREIGN KEY (site_id) REFERENCES public.clock_sites(id) ON DELETE SET NULL;
  END IF;
END $$;

ALTER TABLE public.clock_sites ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Boss manages own clock_sites" ON public.clock_sites;
CREATE POLICY "Boss manages own clock_sites"
  ON public.clock_sites FOR ALL
  TO authenticated
  USING (boss_id = auth.uid())
  WITH CHECK (boss_id = auth.uid());

-- ============================================
-- agent_access_tokens: chave pessoal de cada funcionario para o agente
-- ============================================
CREATE TABLE IF NOT EXISTS public.agent_access_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  worker_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  boss_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  label TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_agent_access_tokens_worker
  ON public.agent_access_tokens(worker_id);

ALTER TABLE public.agent_access_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Boss views own agent tokens" ON public.agent_access_tokens;
CREATE POLICY "Boss views own agent tokens"
  ON public.agent_access_tokens FOR SELECT
  TO authenticated
  USING (boss_id = auth.uid());

-- ============================================
-- Funcao auxiliar: distancia em metros (haversine, sem PostGIS)
-- ============================================
CREATE OR REPLACE FUNCTION public.distance_meters(
  lat1 DOUBLE PRECISION, lng1 DOUBLE PRECISION,
  lat2 DOUBLE PRECISION, lng2 DOUBLE PRECISION
)
RETURNS DOUBLE PRECISION
LANGUAGE sql
IMMUTABLE
STRICT
AS $$
  SELECT 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2)
    + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  ));
$$;

-- ============================================
-- Administrador: gerar e revogar chaves
-- ============================================
CREATE OR REPLACE FUNCTION public.create_agent_token(
  input_worker_id UUID,
  input_label TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_boss_id UUID := auth.uid();
  v_token TEXT;
BEGIN
  IF v_boss_id IS NULL THEN
    RAISE EXCEPTION 'Usuario nao autenticado';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = input_worker_id
      AND role = 'worker'
      AND boss_id = v_boss_id
  ) THEN
    RAISE EXCEPTION 'Colaborador nao encontrado para este administrador';
  END IF;

  -- "ph_" + 64 caracteres hex. Mostrada uma unica vez; so o hash fica salvo.
  v_token := 'ph_' || encode(gen_random_bytes(32), 'hex');

  INSERT INTO public.agent_access_tokens (worker_id, boss_id, token_hash, label)
  VALUES (input_worker_id, v_boss_id, encode(digest(v_token, 'sha256'), 'hex'), input_label);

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
    AND boss_id = auth.uid()
    AND revoked_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chave nao encontrada ou ja revogada';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.create_agent_token(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.revoke_agent_token(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_agent_token(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_agent_token(UUID) TO authenticated;

-- ============================================
-- Agente: identificar o funcionario pela chave (uso interno)
-- ============================================
CREATE OR REPLACE FUNCTION public.agent_resolve_worker(input_token_hash TEXT)
RETURNS TABLE(worker_id UUID, boss_id UUID, full_name TEXT)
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
    AND p.id = t.worker_id
    AND p.role = 'worker'
    AND p.active = TRUE
    AND p.boss_id = t.boss_id
  RETURNING p.id, p.boss_id, p.full_name;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chave de acesso invalida ou revogada'
      USING ERRCODE = '28000';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_whoami(input_token_hash TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_worker RECORD;
  v_sites JSONB;
BEGIN
  SELECT * INTO v_worker FROM public.agent_resolve_worker(input_token_hash);

  SELECT COALESCE(jsonb_agg(jsonb_build_object('name', s.name) ORDER BY s.name), '[]'::jsonb)
  INTO v_sites
  FROM public.clock_sites s
  WHERE s.boss_id = v_worker.boss_id AND s.active = TRUE;

  RETURN jsonb_build_object(
    'worker_name', v_worker.full_name,
    'sites', v_sites
  );
END;
$$;

-- ============================================
-- Agente: registrar batida
-- ============================================
CREATE OR REPLACE FUNCTION public.agent_register_time_log(
  input_token_hash TEXT,
  input_log_type TEXT,
  input_qr_code_value TEXT,
  input_location_latitude DOUBLE PRECISION DEFAULT NULL,
  input_location_longitude DOUBLE PRECISION DEFAULT NULL,
  input_location_accuracy_meters DOUBLE PRECISION DEFAULT NULL,
  input_location_captured_at TIMESTAMPTZ DEFAULT NULL,
  input_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_worker RECORD;
  v_site public.clock_sites%ROWTYPE;
  v_global_qr TEXT;
  v_last RECORD;
  v_recent RECORD;
  v_reasons TEXT[] := '{}';
  v_distance DOUBLE PRECISION;
  v_id UUID;
  v_logged_at TIMESTAMPTZ;
  v_has_location BOOLEAN;
BEGIN
  SELECT * INTO v_worker FROM public.agent_resolve_worker(input_token_hash);

  IF input_log_type IS NULL
     OR input_log_type NOT IN ('clock_in', 'clock_out', 'lunch_start', 'lunch_end') THEN
    RAISE EXCEPTION 'Tipo de batida invalido: use clock_in, clock_out, lunch_start ou lunch_end'
      USING ERRCODE = '22023';
  END IF;

  IF input_qr_code_value IS NULL OR btrim(input_qr_code_value) = '' THEN
    RAISE EXCEPTION 'Codigo do QR obrigatorio' USING ERRCODE = '22023';
  END IF;

  IF input_notes IS NOT NULL AND length(input_notes) > 500 THEN
    RAISE EXCEPTION 'Observacao muito longa (maximo 500 caracteres)' USING ERRCODE = '22023';
  END IF;

  -- 1) QR: precisa ser de uma casa ativa deste administrador...
  SELECT * INTO v_site
  FROM public.clock_sites s
  WHERE s.boss_id = v_worker.boss_id
    AND s.active = TRUE
    AND s.qr_code_value = btrim(input_qr_code_value)
  LIMIT 1;

  -- ...ou, enquanto nenhuma casa foi cadastrada, o QR global antigo da cozinha.
  IF v_site.id IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.clock_sites s
               WHERE s.boss_id = v_worker.boss_id AND s.active = TRUE) THEN
      RAISE EXCEPTION 'QR Code nao reconhecido' USING ERRCODE = '22023';
    END IF;

    SELECT value #>> '{}' INTO v_global_qr
    FROM public.app_config WHERE key = 'kitchen_qr_code' LIMIT 1;

    IF v_global_qr IS NULL OR v_global_qr = '' OR btrim(input_qr_code_value) <> v_global_qr THEN
      RAISE EXCEPTION 'QR Code nao reconhecido' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- 2) Repeticao: mesma batida nos ultimos 2 minutos devolve a que ja existe.
  SELECT tl.id, tl.logged_at, tl.flagged, tl.flag_reasons INTO v_recent
  FROM public.time_logs tl
  WHERE tl.worker_id = v_worker.worker_id
    AND tl.log_type = input_log_type
    AND tl.logged_at > now() - interval '2 minutes'
  ORDER BY tl.logged_at DESC
  LIMIT 1;

  IF v_recent.id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'time_log_id', v_recent.id,
      'logged_at', v_recent.logged_at,
      'log_type', input_log_type,
      'worker_name', v_worker.full_name,
      'site_name', v_site.name,
      'flagged', v_recent.flagged,
      'flag_reasons', to_jsonb(v_recent.flag_reasons),
      'duplicate', TRUE
    );
  END IF;

  -- 3) Localizacao: marca, nao bloqueia.
  v_has_location := input_location_latitude IS NOT NULL AND input_location_longitude IS NOT NULL;

  IF (input_location_latitude IS NULL) <> (input_location_longitude IS NULL) THEN
    RAISE EXCEPTION 'Envie latitude e longitude juntas' USING ERRCODE = '22023';
  END IF;

  IF v_has_location AND (
       input_location_latitude NOT BETWEEN -90 AND 90
       OR input_location_longitude NOT BETWEEN -180 AND 180) THEN
    RAISE EXCEPTION 'Coordenadas fora do intervalo valido' USING ERRCODE = '22023';
  END IF;

  IF NOT v_has_location THEN
    v_reasons := array_append(v_reasons, 'no_location');
  ELSE
    IF input_location_accuracy_meters IS NULL OR input_location_accuracy_meters > 200 THEN
      v_reasons := array_append(v_reasons, 'low_accuracy');
    END IF;

    IF input_location_captured_at IS NOT NULL
       AND abs(extract(epoch FROM (now() - input_location_captured_at))) > 600 THEN
      v_reasons := array_append(v_reasons, 'stale_location');
    END IF;

    IF v_site.id IS NOT NULL AND v_site.latitude IS NOT NULL THEN
      v_distance := public.distance_meters(
        v_site.latitude, v_site.longitude,
        input_location_latitude, input_location_longitude);
      IF v_distance > v_site.radius_meters + LEAST(COALESCE(input_location_accuracy_meters, 0), 100) THEN
        v_reasons := array_append(v_reasons, 'outside_radius');
      END IF;
    END IF;
  END IF;

  -- 4) Sequencia do dia (fuso de Recife): marca, nao bloqueia.
  SELECT tl.log_type INTO v_last
  FROM public.time_logs tl
  WHERE tl.worker_id = v_worker.worker_id
    AND (tl.logged_at AT TIME ZONE 'America/Recife')::date
        = (now() AT TIME ZONE 'America/Recife')::date
  ORDER BY tl.logged_at DESC
  LIMIT 1;

  IF NOT (
    (v_last.log_type IS NULL AND input_log_type = 'clock_in')
    OR (v_last.log_type = 'clock_in' AND input_log_type IN ('lunch_start', 'clock_out'))
    OR (v_last.log_type = 'lunch_start' AND input_log_type = 'lunch_end')
    OR (v_last.log_type = 'lunch_end' AND input_log_type = 'clock_out')
    OR (v_last.log_type = 'clock_out' AND input_log_type = 'clock_in')
  ) THEN
    v_reasons := array_append(v_reasons, 'out_of_sequence');
  END IF;

  INSERT INTO public.time_logs (
    worker_id, boss_id, log_type, log_source, logged_at, qr_code_value,
    location_latitude, location_longitude, location_accuracy_meters, location_captured_at,
    photo_path, photo_skipped_reason, synced, notes, site_id, flagged, flag_reasons
  ) VALUES (
    v_worker.worker_id, v_worker.boss_id, input_log_type, 'agent', now(), btrim(input_qr_code_value),
    input_location_latitude, input_location_longitude, input_location_accuracy_meters, input_location_captured_at,
    NULL, 'agent_mcp', TRUE, input_notes, v_site.id, cardinality(v_reasons) > 0, v_reasons
  )
  RETURNING id, logged_at INTO v_id, v_logged_at;

  RETURN jsonb_build_object(
    'time_log_id', v_id,
    'logged_at', v_logged_at,
    'log_type', input_log_type,
    'worker_name', v_worker.full_name,
    'site_name', v_site.name,
    'flagged', cardinality(v_reasons) > 0,
    'flag_reasons', to_jsonb(v_reasons),
    'duplicate', FALSE
  );
END;
$$;

-- ============================================
-- Agente: listar as proprias batidas
-- ============================================
CREATE OR REPLACE FUNCTION public.agent_list_time_logs(
  input_token_hash TEXT,
  input_from DATE DEFAULT NULL,
  input_to DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_worker RECORD;
  v_today DATE := (now() AT TIME ZONE 'America/Recife')::date;
  v_from DATE := COALESCE(input_from, v_today);
  v_to DATE := COALESCE(input_to, v_from);
  v_logs JSONB;
BEGIN
  SELECT * INTO v_worker FROM public.agent_resolve_worker(input_token_hash);

  IF v_to < v_from THEN
    RAISE EXCEPTION 'Data final antes da inicial' USING ERRCODE = '22023';
  END IF;

  IF v_to - v_from > 31 THEN
    RAISE EXCEPTION 'Periodo maximo de 31 dias' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'log_type', tl.log_type,
           'logged_at', tl.logged_at,
           'source', tl.log_source,
           'flagged', tl.flagged,
           'notes', tl.notes
         ) ORDER BY tl.logged_at), '[]'::jsonb)
  INTO v_logs
  FROM public.time_logs tl
  WHERE tl.worker_id = v_worker.worker_id
    AND (tl.logged_at AT TIME ZONE 'America/Recife')::date BETWEEN v_from AND v_to;

  RETURN jsonb_build_object(
    'worker_name', v_worker.full_name,
    'from', v_from,
    'to', v_to,
    'time_zone', 'America/Recife',
    'logs', v_logs
  );
END;
$$;

REVOKE ALL ON FUNCTION public.agent_resolve_worker(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.agent_whoami(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.agent_register_time_log(TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.agent_list_time_logs(TEXT, DATE, DATE) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.agent_whoami(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.agent_register_time_log(TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TIMESTAMPTZ, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.agent_list_time_logs(TEXT, DATE, DATE) TO service_role;
GRANT EXECUTE ON FUNCTION public.agent_resolve_worker(TEXT) TO service_role;
