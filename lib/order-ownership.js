/**
 * Who owns an order.
 *
 * Orders are linked to accounts by user_id. Some older orders have no user_id
 * and are matched by customer_email instead ("legacy" orders). Orders whose
 * customer deleted their account carry account_deleted_at and are never
 * matched by email again, so a later sign-up with the same email can't see
 * them (see supabase/migrations/20261225000000_orders_account_deleted_at.sql).
 */

/** Same email, ignoring case. */
function sameEmail(a, b) {
  return !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** True if `user` owns `order` (a row with user_id, customer_email, account_deleted_at). */
export function isOrderOwner(order, user) {
  if (!order || !user) return false;
  if (order.user_id) return order.user_id === user.id;
  return !order.account_deleted_at && sameEmail(order.customer_email, user.email);
}

/**
 * Escapes LIKE wildcards (`%`, `_`, `\\`) so they match literally
 * (otherwise a_b@x.com would also match aXb@x.com).
 */
export function escapeLike(value) {
  return String(value ?? "").replace(/[\\%_]/g, "\\$&");
}

/** An escaped email, quoted for use inside a PostgREST or() filter. */
function ilikeLiteral(value) {
  return `"${escapeLike(value).replace(/["\\]/g, "\\$&")}"`;
}

/**
 * PostgREST or() filter selecting every order `user` owns: linked by user_id,
 * or legacy (no user_id, not deleted) with a case-insensitive email match.
 * PostgREST also treats `*` as a wildcard, so emails containing one skip the
 * legacy branch. Callers should still re-check rows with isOrderOwner().
 */
export function ownedOrdersFilter(user) {
  const legacy = user.email && !user.email.includes("*")
    ? `,and(user_id.is.null,account_deleted_at.is.null,customer_email.ilike.${ilikeLiteral(user.email)})`
    : "";
  return `user_id.eq.${user.id}${legacy}`;
}
