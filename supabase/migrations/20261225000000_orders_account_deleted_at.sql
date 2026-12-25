-- Marks orders whose customer deleted their account.
--
-- Orders are kept after account deletion (orders.user_id is ON DELETE SET NULL)
-- for returns and accounting. Older orders are also matched to accounts by
-- customer_email when user_id is null; without a marker, anyone who later
-- signs up with the same email would see a deleted customer's orders.
-- lib/account-deletion.js stamps this column before deleting the auth user,
-- and every email-based ownership check skips rows where it is set.
--
-- Apply BEFORE deploying the code that reads it. Safe to re-run.

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS account_deleted_at timestamptz;

COMMENT ON COLUMN orders.account_deleted_at IS
  'Set when the customer deleted their account. Never match these rows to a user by email.';

-- Every way an account can be deleted (customer, admin panel, Supabase
-- dashboard) clears orders.user_id via ON DELETE SET NULL. Stamp the order at
-- that moment, so linked orders are marked even if the app code didn't.
CREATE OR REPLACE FUNCTION public.orders_mark_account_deleted()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.user_id IS NOT NULL AND NEW.user_id IS NULL THEN
    NEW.account_deleted_at := COALESCE(NEW.account_deleted_at, now());
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS orders_mark_account_deleted ON orders;
CREATE TRIGGER orders_mark_account_deleted
  BEFORE UPDATE OF user_id ON orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_mark_account_deleted();

-- Backfill: accounts deleted before this migration left orders with no
-- user_id and an email nobody is signed up with any more. Mark them, so a
-- future sign-up with that email can't claim them. (Orders whose email still
-- matches a current account are left alone: that account owns them.)
UPDATE orders o
SET account_deleted_at = now()
WHERE o.user_id IS NULL
  AND o.account_deleted_at IS NULL
  AND o.customer_email IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM auth.users u WHERE lower(u.email) = lower(o.customer_email)
  );
