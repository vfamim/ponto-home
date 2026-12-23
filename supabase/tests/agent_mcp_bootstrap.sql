-- Esquema minimo que imita o Supabase de producao, para testar a migration
-- 014 num Postgres local (sem Supabase). NAO rodar no banco de producao.
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto SCHEMA extensions;
DO $$ BEGIN
  CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER ROLE service_role BYPASSRLS;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (
  id UUID PRIMARY KEY,
  instance_id UUID, email TEXT, encrypted_password TEXT, email_confirmed_at TIMESTAMPTZ,
  raw_user_meta_data JSONB, role TEXT, aud TEXT, created_at TIMESTAMPTZ, updated_at TIMESTAMPTZ
);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;

-- Como no Supabase: tabelas e funcoes novas do schema public ficam
-- liberadas para anon/authenticated por padrao; a migration precisa revogar.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;

CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('boss', 'worker')),
  boss_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  pin_code TEXT, phone TEXT, profile_photo_path TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Igual a migration 001: cria o perfil quando nasce um usuario.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.profiles (id, full_name, role)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'full_name', 'New User'),
        COALESCE(NEW.raw_user_meta_data->>'role', 'boss')
    );
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TABLE public.time_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  worker_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  boss_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  log_type TEXT NOT NULL CONSTRAINT time_logs_log_type_check
    CHECK (log_type IN ('clock_in', 'clock_out', 'lunch_start', 'lunch_end')),
  log_source TEXT NOT NULL DEFAULT 'app' CONSTRAINT time_logs_log_source_check
    CHECK (log_source IN ('app', 'manual', 'offline_sync')),
  logged_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  qr_code_value TEXT NOT NULL,
  photo_path TEXT, photo_skipped_reason TEXT,
  synced BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  location_latitude DOUBLE PRECISION, location_longitude DOUBLE PRECISION,
  location_accuracy_meters DOUBLE PRECISION, location_captured_at TIMESTAMPTZ,
  notes TEXT
);
CREATE TABLE public.app_config (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT NOT NULL UNIQUE,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_new_user();

INSERT INTO public.app_config (key, value) VALUES ('kitchen_qr_code', '"QR_DE_TESTE"');
CREATE TABLE public.justifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  worker_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  boss_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  absence_date DATE NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
