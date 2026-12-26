-- ============================================================================
-- Lock the wallet, ban and rating columns of public.users.
--
-- protect_user_columns() (lib/migration_protect_user_columns_v2.sql) does not
-- cover these columns, and the "Users can update own profile" policy lets a
-- signed-in user write any column of their own row. So anyone could set their
-- own sparks_balance or clear their own is_banned through the public API.
--
-- This is a second trigger and it is deliberately NOT SECURITY DEFINER: here
-- current_user is the role that runs the UPDATE.
--   * browser / public API            -> 'authenticated' or 'anon' -> reverted
--   * our SECURITY DEFINER functions  -> 'postgres' (deduct_spark, revoke_spark,
--     complete_quest, admin_set_ban, apply_referral, ...)         -> allowed
--   * server code with the service key -> 'service_role'           -> allowed
-- So none of those functions has to change. Safe to re-run.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.protect_user_wallet()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  NEW.sparks_balance         := OLD.sparks_balance;
  NEW.sparks_received        := OLD.sparks_received;
  NEW.sparks_given           := OLD.sparks_given;
  NEW.is_banned              := OLD.is_banned;
  NEW.avg_rating             := OLD.avg_rating;
  NEW.rating_count           := OLD.rating_count;
  NEW.total_sessions         := OLD.total_sessions;
  NEW.stripe_customer_id     := OLD.stripe_customer_id;
  NEW.stripe_subscription_id := OLD.stripe_subscription_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_user_wallet_trg ON public.users;
CREATE TRIGGER protect_user_wallet_trg
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.protect_user_wallet();
