-- Jaime read-only observability layer for Ponto Home
-- Purpose: expose safe reporting views/RPCs for an assistant without exposing PINs,
-- exact GPS coordinates, photo paths, QR codes, or write capabilities.
--
-- Security model:
-- - Uses SECURITY INVOKER views so Supabase/PostgREST evaluates the caller's RLS.
-- - Existing RLS on public.time_logs/profiles limits authenticated boss users to their own workers.
-- - Do not call these with service_role from Jaime. Prefer a boss JWT or a dedicated DB role
--   granted only on these views/functions.

CREATE OR REPLACE VIEW public.jaime_worker_observability
WITH (security_invoker = true) AS
SELECT
  p.id AS worker_id,
  p.boss_id,
  p.full_name AS worker_name,
  p.active,
  p.created_at,
  p.updated_at
FROM public.profiles p
WHERE p.role = 'worker';

COMMENT ON VIEW public.jaime_worker_observability IS
  'Read-only worker metadata for Jaime observability. Omits pin_code, phone, profile_photo_path.';

CREATE OR REPLACE VIEW public.jaime_time_log_observability
WITH (security_invoker = true) AS
SELECT
  tl.id AS time_log_id,
  tl.worker_id,
  tl.boss_id,
  p.full_name AS worker_name,
  tl.log_type,
  tl.log_source,
  tl.logged_at,
  date(tl.logged_at) AS log_date,
  (tl.location_latitude IS NOT NULL AND tl.location_longitude IS NOT NULL) AS has_location,
  tl.location_accuracy_meters,
  tl.location_captured_at,
  (tl.photo_path IS NOT NULL) AS has_photo,
  tl.photo_skipped_reason,
  tl.synced,
  tl.created_at
FROM public.time_logs tl
JOIN public.profiles p ON p.id = tl.worker_id;

COMMENT ON VIEW public.jaime_time_log_observability IS
  'Safe read-only time logs for Jaime. Omits exact GPS coordinates, photo_path, qr_code_value, and PINs.';

CREATE OR REPLACE VIEW public.jaime_daily_attendance
WITH (security_invoker = true) AS
WITH ordered_logs AS (
  SELECT
    tl.worker_id,
    tl.boss_id,
    p.full_name AS worker_name,
    date(tl.logged_at) AS log_date,
    tl.logged_at,
    tl.log_type,
    lead(tl.logged_at) OVER (
      PARTITION BY tl.worker_id, date(tl.logged_at)
      ORDER BY tl.logged_at
    ) AS next_logged_at,
    lead(tl.log_type) OVER (
      PARTITION BY tl.worker_id, date(tl.logged_at)
      ORDER BY tl.logged_at
    ) AS next_log_type
  FROM public.time_logs tl
  JOIN public.profiles p ON p.id = tl.worker_id
), work_segments AS (
  SELECT
    worker_id,
    boss_id,
    worker_name,
    log_date,
    CASE
      WHEN log_type = 'clock_in' AND next_log_type IN ('lunch_start', 'clock_out')
        THEN next_logged_at - logged_at
      WHEN log_type = 'lunch_end' AND next_log_type = 'clock_out'
        THEN next_logged_at - logged_at
      ELSE interval '0 minutes'
    END AS worked_interval
  FROM ordered_logs
), daily_counts AS (
  SELECT
    tl.worker_id,
    tl.boss_id,
    p.full_name AS worker_name,
    date(tl.logged_at) AS log_date,
    min(tl.logged_at) FILTER (WHERE tl.log_type = 'clock_in') AS first_clock_in,
    max(tl.logged_at) FILTER (WHERE tl.log_type = 'clock_out') AS last_clock_out,
    min(tl.logged_at) FILTER (WHERE tl.log_type = 'lunch_start') AS first_lunch_start,
    max(tl.logged_at) FILTER (WHERE tl.log_type = 'lunch_end') AS last_lunch_end,
    count(*) FILTER (WHERE tl.log_type = 'clock_in') AS clock_in_count,
    count(*) FILTER (WHERE tl.log_type = 'clock_out') AS clock_out_count,
    count(*) FILTER (WHERE tl.log_type = 'lunch_start') AS lunch_start_count,
    count(*) FILTER (WHERE tl.log_type = 'lunch_end') AS lunch_end_count,
    count(*) AS total_logs,
    bool_or(tl.location_latitude IS NOT NULL AND tl.location_longitude IS NOT NULL) AS has_any_location
  FROM public.time_logs tl
  JOIN public.profiles p ON p.id = tl.worker_id
  GROUP BY tl.worker_id, tl.boss_id, p.full_name, date(tl.logged_at)
), worked AS (
  SELECT
    worker_id,
    boss_id,
    worker_name,
    log_date,
    sum(worked_interval) AS worked_interval
  FROM work_segments
  GROUP BY worker_id, boss_id, worker_name, log_date
)
SELECT
  dc.log_date,
  dc.worker_id,
  dc.boss_id,
  dc.worker_name,
  dc.first_clock_in,
  dc.last_clock_out,
  dc.first_lunch_start,
  dc.last_lunch_end,
  dc.clock_in_count,
  dc.clock_out_count,
  dc.lunch_start_count,
  dc.lunch_end_count,
  dc.total_logs,
  dc.has_any_location,
  coalesce(extract(epoch FROM w.worked_interval) / 60, 0)::integer AS worked_minutes,
  480 AS expected_minutes,
  (coalesce(extract(epoch FROM w.worked_interval) / 60, 0)::integer - 480) AS balance_minutes,
  greatest((coalesce(extract(epoch FROM w.worked_interval) / 60, 0)::integer - 480), 0) AS overtime_minutes,
  CASE
    WHEN dc.clock_in_count = 0 THEN 'missing_clock_in'
    WHEN dc.clock_out_count = 0 THEN 'missing_clock_out'
    WHEN dc.lunch_start_count <> dc.lunch_end_count THEN 'lunch_mismatch'
    WHEN dc.total_logs % 2 <> 0 THEN 'odd_number_of_logs'
    ELSE 'ok'
  END AS consistency_status
FROM daily_counts dc
LEFT JOIN worked w
  ON w.worker_id = dc.worker_id
 AND w.log_date = dc.log_date;

COMMENT ON VIEW public.jaime_daily_attendance IS
  'Daily read-only attendance summary for Jaime: worked minutes, balance, overtime, and consistency status.';

CREATE OR REPLACE FUNCTION public.jaime_attendance_report(
  p_start_date date,
  p_end_date date,
  p_worker_id uuid DEFAULT NULL,
  p_only_overtime boolean DEFAULT false,
  p_only_inconsistent boolean DEFAULT false
)
RETURNS TABLE (
  log_date date,
  worker_id uuid,
  boss_id uuid,
  worker_name text,
  first_clock_in timestamp,
  last_clock_out timestamp,
  worked_minutes integer,
  expected_minutes integer,
  balance_minutes integer,
  overtime_minutes integer,
  consistency_status text,
  has_any_location boolean
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT
    jda.log_date,
    jda.worker_id,
    jda.boss_id,
    jda.worker_name,
    jda.first_clock_in,
    jda.last_clock_out,
    jda.worked_minutes,
    jda.expected_minutes,
    jda.balance_minutes,
    jda.overtime_minutes,
    jda.consistency_status,
    jda.has_any_location
  FROM public.jaime_daily_attendance jda
  WHERE jda.log_date >= p_start_date
    AND jda.log_date <= p_end_date
    AND (p_worker_id IS NULL OR jda.worker_id = p_worker_id)
    AND (p_only_overtime = false OR jda.overtime_minutes > 0)
    AND (p_only_inconsistent = false OR jda.consistency_status <> 'ok')
  ORDER BY jda.log_date DESC, jda.worker_name;
$$;

REVOKE ALL ON FUNCTION public.jaime_attendance_report(date, date, uuid, boolean, boolean) FROM PUBLIC;

GRANT SELECT ON public.jaime_worker_observability TO authenticated;
GRANT SELECT ON public.jaime_time_log_observability TO authenticated;
GRANT SELECT ON public.jaime_daily_attendance TO authenticated;
GRANT EXECUTE ON FUNCTION public.jaime_attendance_report(date, date, uuid, boolean, boolean) TO authenticated;
