-- ============================================
-- RPC: create_worker_profile
-- Permite que administradores ("boss") criem colaboradores
-- diretamente sem depender do deploy de Edge Functions.
-- ============================================

CREATE OR REPLACE FUNCTION public.create_worker_profile(
  input_full_name TEXT,
  input_pin_code TEXT,
  input_phone TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_boss_id UUID;
  v_worker_id UUID := gen_random_uuid();
  v_fake_email TEXT;
BEGIN
  v_boss_id := auth.uid();
  IF v_boss_id IS NULL THEN
    RAISE EXCEPTION 'Usuario nao autenticado';
  END IF;

  -- Verifica se o usuario logado e um boss
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_boss_id AND role = 'boss') THEN
    RAISE EXCEPTION 'Apenas administradores podem cadastrar colaboradores';
  END IF;

  -- Valida PIN de 4 digitos
  IF input_pin_code !~ '^\d{4}$' THEN
    RAISE EXCEPTION 'O PIN deve conter exatamente 4 digitos numericos';
  END IF;

  v_fake_email := 'worker_' || replace(v_worker_id::text, '-', '') || '@ponto-home.internal';

  -- Cria o usuario no auth.users
  INSERT INTO auth.users (
    id,
    instance_id,
    email,
    encrypted_password,
    email_confirmed_at,
    raw_user_meta_data,
    role,
    aud,
    created_at,
    updated_at
  ) VALUES (
    v_worker_id,
    '00000000-0000-0000-0000-000000000000',
    v_fake_email,
    crypt(gen_random_uuid()::text, gen_salt('bf')),
    now(),
    jsonb_build_object('full_name', input_full_name, 'role', 'worker'),
    'authenticated',
    'authenticated',
    now(),
    now()
  );

  -- Atualiza o perfil criado pela trigger handle_new_user
  UPDATE public.profiles
  SET boss_id = v_boss_id,
      pin_code = input_pin_code,
      phone = input_phone,
      active = TRUE
  WHERE id = v_worker_id;

  RETURN v_worker_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_worker_profile(TEXT, TEXT, TEXT) TO authenticated;
