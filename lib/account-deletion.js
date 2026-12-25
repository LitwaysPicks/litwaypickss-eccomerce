import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Permanently deletes a customer's account: their personal rows, then the
 * auth user itself. Shared by the web account page (server action) and the
 * mobile app (POST /api/account/delete), so both delete exactly the same data.
 *
 * Orders are kept for the business's records: orders.user_id is
 * ON DELETE SET NULL, so they're unlinked from the person, not removed.
 * Before that, every order of theirs (linked by user_id, or legacy orders
 * linked only by email) is stamped with account_deleted_at, so no later
 * account with the same email can claim them (see lib/order-ownership.js).
 * Notifications cascade with the auth user.
 *
 * Server-only: uses the service-role client. Callers must have already
 * verified that `userId` is the signed-in user.
 *
 * `email` is the account's email, used to find legacy orders.
 *
 * Returns { error } (a Supabase error) on failure, or {} on success.
 */
export async function deleteUserAccount(userId, email) {
  const admin = createAdminClient();

  // Mark their orders first, and stop if that fails: deleting the account
  // without the marker would leave legacy orders claimable by email.
  const deletedAt = new Date().toISOString();
  const { error: linkedError } = await admin
    .from("orders")
    .update({ account_deleted_at: deletedAt })
    .eq("user_id", userId);
  if (linkedError) return { error: linkedError };
  if (email) {
    const { error: legacyError } = await admin
      .from("orders")
      .update({ account_deleted_at: deletedAt })
      .is("user_id", null)
      .is("account_deleted_at", null)
      .ilike("customer_email", email.replace(/[\\%_]/g, "\\$&"));
    if (legacyError) return { error: legacyError };
  }

  // Personal data with no business value once the account is gone.
  for (const table of ["carts", "wishlists", "push_tokens", "users"]) {
    const column = table === "users" ? "id" : "user_id";
    const { error } = await admin.from(table).delete().eq(column, userId);
    if (error) return { error };
  }

  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) return { error };
  return {};
}
