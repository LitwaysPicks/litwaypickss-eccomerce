import { createAdminClient } from "@/lib/supabase/admin";
import { escapeLike, isOrderOwner } from "@/lib/order-ownership";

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
 * Returns { error } (a Supabase error) on failure, or {} on success.
 */
export async function deleteUserAccount(userId) {
  const admin = createAdminClient();

  // The verified login email, not the editable profile row.
  const { data: authData, error: lookupError } = await admin.auth.admin.getUserById(userId);
  if (lookupError || !authData?.user) return { error: lookupError ?? new Error("User not found") };
  const email = authData.user.email;

  // Mark their orders first, and stop if that fails: deleting the account
  // without the marker would leave legacy orders claimable by email.
  // (A database trigger also stamps linked orders when user_id is cleared.)
  const deletedAt = new Date().toISOString();
  const { error: linkedError } = await admin
    .from("orders")
    .update({ account_deleted_at: deletedAt })
    .eq("user_id", userId);
  if (linkedError) return { error: linkedError };

  if (email) {
    // ILIKE only narrows the candidates (PostgREST also treats * as a
    // wildcard); the exact comparison below decides which rows are theirs.
    const { data: candidates, error: findError } = await admin
      .from("orders")
      .select("id, user_id, customer_email, account_deleted_at")
      .is("user_id", null)
      .is("account_deleted_at", null)
      .ilike("customer_email", escapeLike(email));
    if (findError) return { error: findError };
    const ids = (candidates ?? [])
      .filter((o) => isOrderOwner(o, { id: userId, email }))
      .map((o) => o.id);
    if (ids.length) {
      const { error: legacyError } = await admin
        .from("orders")
        .update({ account_deleted_at: deletedAt })
        .in("id", ids);
      if (legacyError) return { error: legacyError };
    }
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
