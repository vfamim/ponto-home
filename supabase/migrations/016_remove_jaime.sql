-- SPEC-003 CA-16: desliga o assistente Jaime (migrations 008 e 011) e apaga a conta dele.
-- Rode depois da 015, que passa as justificativas para o responsável de cada funcionária.
-- Uma transação só, e pode rodar duas vezes.
BEGIN;

DO $$
DECLARE
  v_assistants UUID[];
BEGIN
  IF to_regclass('public.boss_assistant_delegations') IS NULL THEN
    RETURN;
  END IF;
  SELECT coalesce(array_agg(DISTINCT assistant_id), '{}') INTO v_assistants
  FROM public.boss_assistant_delegations WHERE scope = 'jaime_observability';

  -- Apagar a conta apaga em cascata o que estiver em nome dela. Nada pode ir junto.
  IF EXISTS (SELECT 1 FROM public.justifications WHERE boss_id = ANY (v_assistants))
     OR EXISTS (SELECT 1 FROM public.time_logs WHERE boss_id = ANY (v_assistants) OR worker_id = ANY (v_assistants)) THEN
    RAISE EXCEPTION 'Há justificativas ou batidas em nome do assistente. Rode a migration 015 antes.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE boss_id = ANY (v_assistants)) THEN
    RAISE EXCEPTION 'Há funcionárias cadastradas em nome do assistente. Troque o responsável delas ou apague o cadastro antes.';
  END IF;

  DELETE FROM auth.users WHERE id = ANY (v_assistants);
END;
$$;

DROP FUNCTION IF EXISTS public.jaime_attendance_report(DATE, DATE, UUID, BOOLEAN, BOOLEAN);
DROP VIEW IF EXISTS public.jaime_daily_attendance;
DROP VIEW IF EXISTS public.jaime_time_log_observability;
DROP VIEW IF EXISTS public.jaime_worker_observability;

DROP POLICY IF EXISTS "Delegated assistant can view boss profile and workers" ON public.profiles;
DROP POLICY IF EXISTS "Delegated assistant can view boss time logs" ON public.time_logs;
DROP POLICY IF EXISTS "Delegated assistant can manage boss justifications" ON public.justifications;
DROP FUNCTION IF EXISTS public.can_read_as_boss(UUID);
DROP TABLE IF EXISTS public.boss_assistant_delegations;

NOTIFY pgrst, 'reload schema';
COMMIT;
