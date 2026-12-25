import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Permanently deletes a customer's account: their personal rows, then the
 * auth user itself. Shared by the web account page (server action) and the
 * mobile app (POST /api/account/delete), so both delete exactly the same data.
 *
 * Orders are kept for the business's records: orders.user_id is
 * ON DELETE SET NULL, so they're unlinked from the person, not removed.
 * Notifications cascade with the auth user.
 *
 * Server-only: uses the service-role client. Callers must have already
 * verified that `userId` is the signed-in user.
 *
 * Returns { error } (a Supabase error) on failure, or {} on success.
 */
export async function deleteUserAccount(userId) {
  const admin = createAdminClient();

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
