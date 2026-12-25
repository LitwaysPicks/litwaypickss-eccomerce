-- Marks orders whose customer deleted their account.
--
-- Orders are kept after account deletion (orders.user_id is ON DELETE SET NULL)
-- for returns and accounting. Older orders are also matched to accounts by
-- customer_email when user_id is null; without a marker, anyone who later
-- signs up with the same email would see a deleted customer's orders.
-- lib/account-deletion.js stamps this column before deleting the auth user,
-- and every email-based ownership check skips rows where it is set.
--
-- Apply BEFORE deploying the code that reads it.

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS account_deleted_at timestamptz;

COMMENT ON COLUMN orders.account_deleted_at IS
  'Set when the customer deleted their account. Never match these rows to a user by email.';
