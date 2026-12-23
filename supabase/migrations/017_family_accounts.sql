-- SPEC-004: PIN único entre funcionárias ativas e até 3 ativas por responsável.
-- Uma transação só, e pode rodar duas vezes. Para sem mudar nada se já houver PIN repetido.
BEGIN;

-- O funcionário entra só com o PIN, então ele precisa apontar para uma pessoa só.
CREATE UNIQUE INDEX IF NOT EXISTS profiles_active_pin_key
  ON public.profiles (pin_code)
  WHERE role = 'worker' AND active;

CREATE OR REPLACE FUNCTION public.limit_active_workers()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Só quando alguém passa a contar. Editar quem já conta nunca é barrado.
  IF NEW.role <> 'worker' OR NOT NEW.active OR NEW.boss_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.role = 'worker' AND OLD.active AND OLD.boss_id = NEW.boss_id THEN
    RETURN NEW;
  END IF;

  -- Um cadastro por vez em cada responsável, para dois juntos não passarem do limite.
  PERFORM pg_advisory_xact_lock(hashtextextended('active_workers:' || NEW.boss_id, 0));
  IF (SELECT count(*) FROM profiles WHERE boss_id = NEW.boss_id AND role = 'worker' AND active AND id <> NEW.id) >= 3 THEN
    RAISE EXCEPTION 'Limite de 3 funcionárias ativas. Desative uma para continuar.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.limit_active_workers() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS limit_active_workers ON public.profiles;
CREATE TRIGGER limit_active_workers
  BEFORE INSERT OR UPDATE OF active, boss_id, role ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.limit_active_workers();

COMMIT;
