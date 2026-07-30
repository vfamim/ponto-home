-- Migration 009: Add justifications table for absences
-- Purpose: allow recording when an absence is justified, preventing it from being treated as an unexcused absence.

CREATE TABLE IF NOT EXISTS public.justifications (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    worker_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    boss_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    absence_date DATE NOT NULL,
    reason TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (worker_id, absence_date)
);

CREATE INDEX IF NOT EXISTS idx_justifications_worker_date 
    ON public.justifications(worker_id, absence_date);
CREATE INDEX IF NOT EXISTS idx_justifications_boss_date 
    ON public.justifications(boss_id, absence_date);

-- Enable RLS
ALTER TABLE public.justifications ENABLE ROW LEVEL SECURITY;

-- RLS Policies
CREATE POLICY "Boss can manage justifications for their workers"
    ON public.justifications
    FOR ALL
    TO authenticated
    USING (boss_id = auth.uid())
    WITH CHECK (boss_id = auth.uid());

CREATE POLICY "Workers can view their own justifications"
    ON public.justifications
    FOR SELECT
    TO authenticated
    USING (worker_id = auth.uid());

-- Grant access to authenticated users (Boss/Worker) via PostgREST
GRANT SELECT, INSERT, UPDATE, DELETE ON public.justifications TO authenticated;
