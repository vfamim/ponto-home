-- SPEC-002: limite de tentativas de PIN que sobrevive ao erro.
-- Pode rodar mais de uma vez. Compatível com o app já instalado nos celulares.
--
-- A tentativa errada precisa ser gravada numa transação que termina bem. Por isso as RPCs
-- não usam RAISE para PIN errado: respondem o erro como resultado. O RAISE fica para quem
-- já está bloqueado, caso em que não há nada para gravar.
--
-- Cuidado ao mudar as respostas: o PostgREST deixa quem chama aplicar filtros e conversões sobre
-- o resultado, na mesma transação. Se a resposta de PIN errado tiver conteúdo, dá para provocar
-- um erro só nela e desfazer a contagem. Por isso PIN errado devolve sempre a lista vazia, e PIN
-- certo devolve uma lista. Os testes em supabase/tests/pin-lockout.test.mjs cobrem isso.

BEGIN;

CREATE TABLE IF NOT EXISTS public.pin_attempts (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_key TEXT NOT NULL,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.pin_attempts IS
  'PINs errados por origem (IP). Guarda no máximo 24 horas. Apagar linhas desbloqueia a origem.';

CREATE INDEX IF NOT EXISTS idx_pin_attempts_client
  ON public.pin_attempts (client_key, attempted_at);

ALTER TABLE public.pin_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pin_attempts FROM PUBLIC, anon, authenticated;

-- Origem da chamada: o IP visto pela borda (Cloudflare). IPv6 conta por rede /64, porque um
-- mesmo aparelho troca de endereço dentro dela. Sem IP válido, todos dividem uma só origem.
CREATE OR REPLACE FUNCTION public.pin_client_key()
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_headers JSONB := NULLIF(current_setting('request.headers', TRUE), '')::jsonb;
  v_ip INET;
BEGIN
  v_ip := trim(COALESCE(
    v_headers ->> 'cf-connecting-ip',
    split_part(v_headers ->> 'x-forwarded-for', ',', 1)
  ))::inet;
  IF family(v_ip) = 6 THEN
    RETURN network(set_masklen(v_ip, 64))::text;
  END IF;
  RETURN COALESCE(host(v_ip), 'sem-ip');
EXCEPTION WHEN invalid_text_representation THEN
  RETURN 'sem-ip';
END;
$$;

-- Chamada antes de conferir qualquer PIN. Para tudo se a origem estiver bloqueada.
CREATE OR REPLACE FUNCTION public.pin_guard()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_key TEXT := public.pin_client_key();
  v_recent INT;
  v_day INT;
BEGIN
  -- GET roda em transação só de leitura: o erro não seria contado, então nem confere o PIN.
  IF current_setting('transaction_read_only') = 'on' THEN
    RAISE EXCEPTION 'Use POST' USING ERRCODE = 'PT405';
  END IF;
  -- Estas preferências fazem o PostgREST desfazer a transação depois de a função responder.
  IF NULLIF(current_setting('request.headers', TRUE), '')::jsonb ->> 'prefer' ~* '(max-affected|tx)\s*=' THEN
    RAISE EXCEPTION 'Unsupported Prefer header' USING ERRCODE = 'PT400';
  END IF;

  -- Uma tentativa por vez em cada origem, para chamadas em paralelo não passarem do limite.
  PERFORM pg_advisory_xact_lock(hashtextextended('pin_attempts:' || v_key, 0));

  SELECT count(*) FILTER (WHERE attempted_at > now() - interval '15 minutes'), count(*)
  INTO v_recent, v_day
  FROM public.pin_attempts
  WHERE client_key = v_key AND attempted_at > now() - interval '24 hours';

  IF v_day >= 20 THEN
    RAISE EXCEPTION 'Muitos PINs errados hoje. Fale com o responsável.' USING ERRCODE = 'PT429';
  ELSIF v_recent >= 5 THEN
    RAISE EXCEPTION 'Muitos PINs errados. Espere 15 minutos e tente de novo.' USING ERRCODE = 'PT429';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.pin_record_failure()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM public.pin_attempts WHERE attempted_at < now() - interval '24 hours';
  INSERT INTO public.pin_attempts (client_key) VALUES (public.pin_client_key());
END;
$$;

REVOKE ALL ON FUNCTION public.pin_client_key() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pin_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pin_record_failure() FROM PUBLIC, anon, authenticated;

-- Devolve a mesma lista JSON de antes; PIN errado devolve lista vazia, que o app já trata.
DROP FUNCTION IF EXISTS public.verify_pin(TEXT);
CREATE FUNCTION public.verify_pin(input_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_workers JSONB;
BEGIN
  PERFORM public.pin_guard();

  SELECT jsonb_agg(jsonb_build_object('user_id', p.id, 'full_name', p.full_name, 'boss_id', p.boss_id))
  INTO v_workers
  FROM public.profiles p
  WHERE p.pin_code = input_pin AND p.role = 'worker' AND p.active = TRUE;

  IF v_workers IS NULL THEN
    PERFORM public.pin_record_failure();
    RETURN '[]'::jsonb;
  END IF;
  RETURN v_workers;
END;
$$;

-- A versão de 7 parâmetros (migration 007) continuava exposta. A de 8 atende as duas chamadas.
DROP FUNCTION IF EXISTS public.register_time_log_by_pin(
  TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TIMESTAMPTZ
);
DROP FUNCTION IF EXISTS public.register_time_log_by_pin(
  TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TIMESTAMPTZ, TEXT
);
-- Sucesso: lista com o id da batida. PIN errado: lista vazia com HTTP 403, que o app trata como erro.
CREATE FUNCTION public.register_time_log_by_pin(
  input_pin TEXT,
  input_log_type TEXT,
  input_qr_code_value TEXT,
  input_location_latitude DOUBLE PRECISION,
  input_location_longitude DOUBLE PRECISION,
  input_location_accuracy_meters DOUBLE PRECISION,
  input_location_captured_at TIMESTAMPTZ,
  input_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_worker_id UUID;
  v_boss_id UUID;
  v_expected_qr TEXT;
  v_time_log_id UUID;
BEGIN
  PERFORM public.pin_guard();

  -- Confere o resto da chamada antes do PIN. Depois dele, um erro revelaria que o PIN está certo.
  SELECT value #>> '{}'
  INTO v_expected_qr
  FROM public.app_config
  WHERE key = 'kitchen_qr_code';

  IF v_expected_qr IS NOT NULL AND v_expected_qr <> '' AND input_qr_code_value IS DISTINCT FROM v_expected_qr THEN
    RAISE EXCEPTION 'Invalid QR code';
  END IF;

  IF input_log_type IS NULL OR input_log_type NOT IN ('clock_in', 'clock_out', 'lunch_start', 'lunch_end') THEN
    RAISE EXCEPTION 'Invalid log type';
  END IF;

  IF input_qr_code_value IS NULL
    OR input_location_latitude NOT BETWEEN -90 AND 90
    OR input_location_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Invalid location or QR code';
  END IF;

  SELECT p.id, p.boss_id
  INTO v_worker_id, v_boss_id
  FROM public.profiles p
  WHERE p.pin_code = input_pin AND p.role = 'worker' AND p.active = TRUE AND p.boss_id IS NOT NULL
  LIMIT 1;

  IF v_worker_id IS NULL THEN
    PERFORM public.pin_record_failure();
    PERFORM set_config('response.status', '403', TRUE);
    RETURN '[]'::jsonb;
  END IF;

  INSERT INTO public.time_logs (
    worker_id, boss_id, log_type, log_source, logged_at, qr_code_value,
    location_latitude, location_longitude, location_accuracy_meters, location_captured_at,
    photo_path, photo_skipped_reason, synced, notes
  ) VALUES (
    v_worker_id, v_boss_id, input_log_type, 'app', now(), input_qr_code_value,
    input_location_latitude, input_location_longitude, input_location_accuracy_meters, input_location_captured_at,
    NULL, 'gps_location_used', TRUE, input_notes
  ) RETURNING id INTO v_time_log_id;

  RETURN jsonb_build_array(v_time_log_id);
END;
$$;

REVOKE ALL ON FUNCTION public.verify_pin(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.register_time_log_by_pin(
  TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TIMESTAMPTZ, TEXT
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_pin(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.register_time_log_by_pin(
  TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TIMESTAMPTZ, TEXT
) TO anon, authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
