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
 * Escapes an email for an ILIKE pattern, so `_` and `%` match literally
 * (otherwise a_b@x.com would also match aXb@x.com), and quotes it for use
 * inside a PostgREST or() filter.
 */
function ilikeLiteral(value) {
  const escaped = String(value ?? "").replace(/[\\%_]/g, "\\$&");
  return `"${escaped.replace(/["\\]/g, "\\$&")}"`;
}

/**
 * PostgREST or() filter selecting every order `user` owns: linked by user_id,
 * or legacy (no user_id, not deleted) with a case-insensitive exact email match.
 */
export function ownedOrdersFilter(user) {
  const legacy = user.email
    ? `,and(user_id.is.null,account_deleted_at.is.null,customer_email.ilike.${ilikeLiteral(user.email)})`
    : "";
  return `user_id.eq.${user.id}${legacy}`;
}
