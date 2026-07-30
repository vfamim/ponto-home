-- Migration 011: Delegate Ponto Home observability to Jaime's dedicated Auth user
--
-- Goal:
-- - Keep Jaime as a normal authenticated Supabase user, not service_role.
-- - Allow jaime@ponto-home.com to read the original boss's workers/time logs
--   through RLS, without transferring worker ownership.
-- - Allow Jaime to manage absence justifications for the delegated boss only.
--
-- Expected users:
-- - Owner/boss: vfamim@gmail.com
-- - Assistant: jaime@ponto-home.com

CREATE TABLE IF NOT EXISTS public.boss_assistant_delegations (
    assistant_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    boss_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    scope TEXT NOT NULL DEFAULT 'jaime_observability',
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (assistant_id, boss_id, scope)
);

ALTER TABLE public.boss_assistant_delegations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Bosses can view their assistant delegations" ON public.boss_assistant_delegations;
CREATE POLICY "Bosses can view their assistant delegations"
    ON public.boss_assistant_delegations
    FOR SELECT
    TO authenticated
    USING (boss_id = auth.uid() OR assistant_id = auth.uid());

DROP POLICY IF EXISTS "Service role full access on boss assistant delegations" ON public.boss_assistant_delegations;
CREATE POLICY "Service role full access on boss assistant delegations"
    ON public.boss_assistant_delegations
    FOR ALL
    TO service_role
    USING (TRUE)
    WITH CHECK (TRUE);

GRANT SELECT ON public.boss_assistant_delegations TO authenticated;

-- SECURITY DEFINER avoids RLS recursion while evaluating delegation inside policies.
CREATE OR REPLACE FUNCTION public.can_read_as_boss(p_boss_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        p_boss_id = auth.uid()
        OR EXISTS (
            SELECT 1
            FROM public.boss_assistant_delegations d
            WHERE d.assistant_id = auth.uid()
              AND d.boss_id = p_boss_id
              AND d.scope = 'jaime_observability'
              AND d.active = TRUE
        );
$$;

REVOKE ALL ON FUNCTION public.can_read_as_boss(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_read_as_boss(UUID) TO authenticated;

-- Ensure Auth profile rows exist and Jaime is a normal boss profile.
INSERT INTO public.profiles (id, full_name, role, active)
SELECT u.id, 'Jaime Ponto Home', 'boss', TRUE
FROM auth.users u
WHERE lower(u.email) = 'jaime@ponto-home.com'
ON CONFLICT (id) DO UPDATE
SET full_name = EXCLUDED.full_name,
    role = 'boss',
    active = TRUE;

-- Delegate the original boss's workers/logs to Jaime.
INSERT INTO public.boss_assistant_delegations (assistant_id, boss_id, scope, active)
SELECT assistant.id, boss.id, 'jaime_observability', TRUE
FROM auth.users assistant
JOIN auth.users boss ON lower(boss.email) = 'vfamim@gmail.com'
WHERE lower(assistant.email) = 'jaime@ponto-home.com'
ON CONFLICT (assistant_id, boss_id, scope) DO UPDATE
SET active = TRUE;

-- Add delegation-aware SELECT policies. Existing boss/worker policies remain intact.
DROP POLICY IF EXISTS "Delegated assistant can view boss profile and workers" ON public.profiles;
CREATE POLICY "Delegated assistant can view boss profile and workers"
    ON public.profiles
    FOR SELECT
    TO authenticated
    USING (public.can_read_as_boss(id) OR public.can_read_as_boss(boss_id));

DROP POLICY IF EXISTS "Delegated assistant can view boss time logs" ON public.time_logs;
CREATE POLICY "Delegated assistant can view boss time logs"
    ON public.time_logs
    FOR SELECT
    TO authenticated
    USING (public.can_read_as_boss(boss_id));

DROP POLICY IF EXISTS "Delegated assistant can manage boss justifications" ON public.justifications;
CREATE POLICY "Delegated assistant can manage boss justifications"
    ON public.justifications
    FOR ALL
    TO authenticated
    USING (public.can_read_as_boss(boss_id))
    WITH CHECK (public.can_read_as_boss(boss_id));

-- Verification query after applying:
-- SELECT
--   assistant.email AS assistant_email,
--   boss.email AS boss_email,
--   d.scope,
--   d.active
-- FROM public.boss_assistant_delegations d
-- JOIN auth.users assistant ON assistant.id = d.assistant_id
-- JOIN auth.users boss ON boss.id = d.boss_id
-- WHERE lower(assistant.email) = 'jaime@ponto-home.com';
