-- SPEC-003: jornada por funcionária e relatório diário com falta, folga e dia incompleto.
-- Uma transação só, e pode rodar duas vezes. Nenhuma batida é alterada.
BEGIN;

-- ============================================
-- Jornadas: cada mudança é uma nova versão, com data de início
-- ============================================
CREATE TABLE IF NOT EXISTS public.work_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  worker_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  starts_on DATE NOT NULL,
  late_tolerance_minutes INTEGER NOT NULL DEFAULT 10 CHECK (late_tolerance_minutes BETWEEN 0 AND 240),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (worker_id, starts_on)
);
COMMENT ON TABLE public.work_schedules IS
  'Versões da jornada. Vale a mais recente que já começou. Sem nenhum dia em work_schedule_days, a jornada está encerrada.';

CREATE TABLE IF NOT EXISTS public.work_schedule_days (
  schedule_id UUID NOT NULL REFERENCES public.work_schedules(id) ON DELETE CASCADE,
  weekday SMALLINT NOT NULL CHECK (weekday BETWEEN 0 AND 6), -- 0 = domingo
  starts_at TIME NOT NULL,
  ends_at TIME NOT NULL,
  break_minutes INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (schedule_id, weekday),
  CHECK (ends_at > starts_at),
  CHECK (break_minutes >= 0 AND break_minutes < extract(epoch FROM ends_at - starts_at) / 60)
);

ALTER TABLE public.work_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_schedule_days ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Boss can view work schedules" ON public.work_schedules;
CREATE POLICY "Boss can view work schedules"
  ON public.work_schedules FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = worker_id AND p.boss_id = auth.uid()));

DROP POLICY IF EXISTS "Boss can delete work schedules" ON public.work_schedules;
CREATE POLICY "Boss can delete work schedules"
  ON public.work_schedules FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = worker_id AND p.boss_id = auth.uid()));

-- Vê os dias quem vê a jornada.
DROP POLICY IF EXISTS "Boss can view work schedule days" ON public.work_schedule_days;
CREATE POLICY "Boss can view work schedule days"
  ON public.work_schedule_days FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.work_schedules s WHERE s.id = schedule_id));

-- Gravar só pela função abaixo, que valida a jornada inteira.
REVOKE ALL ON public.work_schedules, public.work_schedule_days FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.work_schedules TO authenticated;
GRANT SELECT ON public.work_schedule_days TO authenticated;
GRANT ALL ON public.work_schedules, public.work_schedule_days TO service_role;

-- p_days: [{"weekday": 1, "starts_at": "08:00", "ends_at": "17:00", "break_minutes": 60}, ...]
CREATE OR REPLACE FUNCTION public.save_work_schedule(
  p_worker_id UUID,
  p_starts_on DATE,
  p_days JSONB,
  p_late_tolerance_minutes INTEGER DEFAULT 10
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id UUID;
  v_day RECORD;
  v_seen SMALLINT[] := '{}';
  v_names TEXT[] := ARRAY['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM profiles WHERE id = p_worker_id AND role = 'worker' AND boss_id = auth.uid() AND active
  ) THEN
    RAISE EXCEPTION 'Funcionária não encontrada ou inativa.' USING ERRCODE = '42501';
  END IF;
  IF p_starts_on IS NULL THEN
    RAISE EXCEPTION 'Informe a data de início da jornada.' USING ERRCODE = '22023';
  END IF;
  IF p_late_tolerance_minutes IS NULL OR p_late_tolerance_minutes NOT BETWEEN 0 AND 240 THEN
    RAISE EXCEPTION 'A tolerância deve ficar entre 0 e 240 minutos.' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_days) IS DISTINCT FROM 'array' OR jsonb_array_length(p_days) = 0 THEN
    RAISE EXCEPTION 'Marque pelo menos um dia de trabalho.' USING ERRCODE = '22023';
  END IF;

  FOR v_day IN
    SELECT * FROM jsonb_to_recordset(p_days) AS d(weekday SMALLINT, starts_at TIME, ends_at TIME, break_minutes INTEGER)
  LOOP
    IF v_day.weekday IS NULL OR v_day.weekday NOT BETWEEN 0 AND 6 OR v_day.weekday = ANY (v_seen) THEN
      RAISE EXCEPTION 'Dia da semana inválido ou repetido.' USING ERRCODE = '22023';
    END IF;
    v_seen := v_seen || v_day.weekday;
    IF v_day.starts_at IS NULL OR v_day.ends_at IS NULL OR v_day.ends_at <= v_day.starts_at THEN
      RAISE EXCEPTION 'Corrija %: a saída deve ser depois da entrada.', v_names[v_day.weekday + 1] USING ERRCODE = '22023';
    END IF;
    IF v_day.break_minutes IS NULL OR v_day.break_minutes < 0
       OR v_day.break_minutes >= extract(epoch FROM v_day.ends_at - v_day.starts_at) / 60 THEN
      RAISE EXCEPTION 'Corrija %: o almoço deve ser menor que o período de trabalho.', v_names[v_day.weekday + 1] USING ERRCODE = '22023';
    END IF;
  END LOOP;

  INSERT INTO work_schedules (worker_id, starts_on, late_tolerance_minutes)
  VALUES (p_worker_id, p_starts_on, p_late_tolerance_minutes)
  ON CONFLICT (worker_id, starts_on) DO UPDATE SET late_tolerance_minutes = EXCLUDED.late_tolerance_minutes
  RETURNING id INTO v_id;

  DELETE FROM work_schedule_days WHERE schedule_id = v_id;
  INSERT INTO work_schedule_days (schedule_id, weekday, starts_at, ends_at, break_minutes)
  SELECT v_id, d.weekday, d.starts_at, d.ends_at, d.break_minutes
  FROM jsonb_to_recordset(p_days) AS d(weekday SMALLINT, starts_at TIME, ends_at TIME, break_minutes INTEGER);

  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.save_work_schedule(UUID, DATE, JSONB, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_work_schedule(UUID, DATE, JSONB, INTEGER) TO authenticated;

-- Desativar encerra a jornada hoje, ou amanhã se ela já bateu ponto hoje, para o último dia ter saldo.
CREATE OR REPLACE FUNCTION public.end_work_schedule()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ends_on DATE := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_id UUID;
BEGIN
  IF EXISTS (
    SELECT 1 FROM time_logs
    WHERE worker_id = NEW.id AND (logged_at::timestamptz AT TIME ZONE 'America/Sao_Paulo')::date = v_ends_on
  ) THEN
    v_ends_on := v_ends_on + 1;
  END IF;

  DELETE FROM work_schedules WHERE worker_id = NEW.id AND starts_on >= v_ends_on;
  IF EXISTS (SELECT 1 FROM work_schedules WHERE worker_id = NEW.id) THEN
    INSERT INTO work_schedules (worker_id, starts_on) VALUES (NEW.id, v_ends_on);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.end_work_schedule() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS end_work_schedule_on_deactivation ON public.profiles;
CREATE TRIGGER end_work_schedule_on_deactivation
  AFTER UPDATE OF active ON public.profiles
  FOR EACH ROW WHEN (OLD.active AND NOT NEW.active AND NEW.role = 'worker')
  EXECUTE FUNCTION public.end_work_schedule();

-- ============================================
-- Justificativas: pertencem sempre ao responsável da funcionária
-- ============================================
CREATE OR REPLACE FUNCTION public.set_justification_boss()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  SELECT p.boss_id INTO NEW.boss_id FROM profiles p WHERE p.id = NEW.worker_id;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.set_justification_boss() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS set_justification_boss ON public.justifications;
CREATE TRIGGER set_justification_boss
  BEFORE INSERT OR UPDATE ON public.justifications
  FOR EACH ROW EXECUTE FUNCTION public.set_justification_boss();

UPDATE public.justifications j
SET boss_id = p.boss_id
FROM public.profiles p
WHERE p.id = j.worker_id AND p.boss_id IS NOT NULL AND j.boss_id <> p.boss_id;

-- ============================================
-- Relatório: uma linha por funcionária e dia, até hoje, no fuso de Brasília
-- ============================================
DROP VIEW IF EXISTS public.attendance_days;

CREATE VIEW public.attendance_days
WITH (security_invoker = true) AS
WITH logs AS (
  SELECT
    tl.worker_id,
    (tl.logged_at::timestamptz AT TIME ZONE 'America/Sao_Paulo')::date AS work_date,
    tl.logged_at::timestamptz AS logged_at,
    tl.log_type
  FROM public.time_logs tl
), ordered AS (
  SELECT
    *,
    lead(logged_at) OVER w AS next_at,
    lead(log_type) OVER w AS next_type
  FROM logs
  WINDOW w AS (PARTITION BY worker_id, work_date ORDER BY logged_at)
), punches AS (
  SELECT
    worker_id,
    work_date,
    string_agg(log_type, '>' ORDER BY logged_at) AS sequence,
    count(*) AS total_logs,
    count(*) FILTER (WHERE log_type = 'clock_in') AS clock_in_count,
    count(*) FILTER (WHERE log_type = 'clock_out') AS clock_out_count,
    count(*) FILTER (WHERE log_type = 'lunch_start') AS lunch_start_count,
    count(*) FILTER (WHERE log_type = 'lunch_end') AS lunch_end_count,
    min(logged_at) FILTER (WHERE log_type = 'clock_in') AS first_clock_in,
    max(logged_at) FILTER (WHERE log_type = 'clock_out') AS last_clock_out,
    min(logged_at) FILTER (WHERE log_type = 'lunch_start') AS first_lunch_start,
    max(logged_at) FILTER (WHERE log_type = 'lunch_end') AS last_lunch_end,
    -- Só o que as batidas provam: nada é suposto quando falta uma.
    round(coalesce(sum(extract(epoch FROM next_at - logged_at)) FILTER (
      WHERE (log_type = 'clock_in' AND next_type IN ('lunch_start', 'clock_out'))
         OR (log_type = 'lunch_end' AND next_type = 'clock_out')
    ), 0) / 60)::integer AS worked_minutes
  FROM ordered
  GROUP BY worker_id, work_date
), today AS (
  SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date AS today
), calendar AS (
  SELECT p.id AS worker_id, p.boss_id, p.full_name, t.today, g::date AS work_date
  FROM public.profiles p
  CROSS JOIN today t
  CROSS JOIN LATERAL generate_series(
    least(
      (SELECT min(s.starts_on) FROM public.work_schedules s WHERE s.worker_id = p.id),
      (SELECT min(x.work_date) FROM punches x WHERE x.worker_id = p.id)
    )::timestamp,
    t.today::timestamp,
    interval '1 day'
  ) g
  WHERE p.role = 'worker'
), days AS (
  SELECT
    c.*,
    x.sequence, x.total_logs, x.clock_in_count, x.clock_out_count, x.lunch_start_count, x.lunch_end_count,
    x.first_clock_in, x.last_clock_out, x.first_lunch_start, x.last_lunch_end, x.worked_minutes,
    j.reason AS justification,
    s.late_tolerance_minutes,
    EXISTS (SELECT 1 FROM public.work_schedule_days a WHERE a.schedule_id = s.id) AS has_schedule,
    d.starts_at,
    coalesce(d.break_minutes, 0) AS break_minutes,
    coalesce(extract(epoch FROM d.ends_at - d.starts_at) / 60 - d.break_minutes, 0)::integer AS planned_minutes
  FROM calendar c
  LEFT JOIN punches x ON x.worker_id = c.worker_id AND x.work_date = c.work_date
  LEFT JOIN public.justifications j ON j.worker_id = c.worker_id AND j.absence_date = c.work_date
  LEFT JOIN LATERAL (
    SELECT ws.id, ws.late_tolerance_minutes
    FROM public.work_schedules ws
    WHERE ws.worker_id = c.worker_id AND ws.starts_on <= c.work_date
    ORDER BY ws.starts_on DESC
    LIMIT 1
  ) s ON true
  LEFT JOIN public.work_schedule_days d ON d.schedule_id = s.id AND d.weekday = extract(dow FROM c.work_date)
), checked AS (
  SELECT
    *,
    CASE
      WHEN total_logs IS NULL OR work_date = today THEN '{}'::text[]
      ELSE array_remove(ARRAY[
        CASE WHEN clock_in_count = 0 THEN 'missing_clock_in' END,
        CASE WHEN lunch_start_count = 0 AND (lunch_end_count > 0 OR break_minutes > 0) THEN 'missing_lunch_start' END,
        CASE WHEN lunch_end_count = 0 AND (lunch_start_count > 0 OR break_minutes > 0) THEN 'missing_lunch_end' END,
        CASE WHEN clock_out_count = 0 THEN 'missing_clock_out' END,
        CASE WHEN greatest(clock_in_count, lunch_start_count, lunch_end_count, clock_out_count) > 1 THEN 'repeated_log' END,
        CASE WHEN total_logs = 4 AND greatest(clock_in_count, lunch_start_count, lunch_end_count, clock_out_count) = 1
                  AND sequence <> 'clock_in>lunch_start>lunch_end>clock_out'
               OR total_logs = 2 AND sequence = 'clock_out>clock_in'
             THEN 'wrong_order' END
      ], NULL)
    END AS issues
  FROM days
), classified AS (
  SELECT
    *,
    CASE
      WHEN NOT has_schedule THEN 'no_schedule'
      WHEN total_logs IS NULL AND starts_at IS NULL THEN 'day_off'
      WHEN total_logs IS NULL AND justification IS NOT NULL THEN 'justified'
      WHEN work_date = today THEN 'in_progress'
      WHEN total_logs IS NULL THEN 'absent'
      WHEN cardinality(issues) > 0 THEN 'incomplete'
      ELSE 'complete'
    END AS status
  FROM checked
  WHERE has_schedule OR total_logs IS NOT NULL
)
SELECT
  work_date,
  worker_id,
  boss_id,
  full_name AS worker_name,
  status,
  issues,
  coalesce(worked_minutes, 0) AS worked_minutes,
  CASE status WHEN 'no_schedule' THEN NULL WHEN 'justified' THEN 0 ELSE planned_minutes END AS expected_minutes,
  CASE
    WHEN status IN ('no_schedule', 'in_progress', 'incomplete') THEN NULL
    WHEN status IN ('day_off', 'justified') THEN 0
    ELSE coalesce(worked_minutes, 0) - planned_minutes
  END AS balance_minutes,
  CASE WHEN late > late_tolerance_minutes THEN late ELSE 0 END AS late_minutes,
  first_clock_in AT TIME ZONE 'America/Sao_Paulo' AS clock_in_local,
  first_lunch_start AT TIME ZONE 'America/Sao_Paulo' AS lunch_start_local,
  last_lunch_end AT TIME ZONE 'America/Sao_Paulo' AS lunch_end_local,
  last_clock_out AT TIME ZONE 'America/Sao_Paulo' AS clock_out_local,
  justification
FROM classified
CROSS JOIN LATERAL (
  SELECT floor(extract(epoch FROM
    first_clock_in AT TIME ZONE 'America/Sao_Paulo' - (work_date + starts_at)) / 60)::integer AS late
) l;

COMMENT ON VIEW public.attendance_days IS
  'Presença por funcionária e dia. status: complete, incomplete, absent, justified, day_off, in_progress, no_schedule. Saldo vazio = não dá para calcular. Sem PIN, telefone, foto ou coordenadas.';

REVOKE ALL ON public.attendance_days FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.attendance_days TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
