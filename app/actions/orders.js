"use server";

import { friendlyError } from "@/lib/friendly-error";

import { createClient } from "@/lib/supabase/server";
import { isOrderOwner, ownedOrdersFilter } from "@/lib/order-ownership";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Fetch all orders for the currently authenticated user.
 * Matches by user_id (new orders) OR customer_email when user_id is null
 * (legacy rows from before the user_id column existed).
 * Re-validates the session on every call — never trusts client-supplied email.
 * Uses the service-role client to bypass RLS (safe: auth is validated first).
 */
export async function fetchMyOrdersAction() {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return { error: "Please sign in to continue." };

    const admin = createAdminClient();
    const { data, error } = await admin
      .from("orders")
      .select(
        "id, external_id, created_at, final_total, payment_status, items, delivery_city, delivery_state, customer_first_name, customer_last_name, user_id, customer_email, account_deleted_at",
      )
      .or(ownedOrdersFilter(user))
      .order("created_at", { ascending: false });

    if (error) return { error: friendlyError(error) };
    // The filter narrows; isOrderOwner decides. Internal columns are dropped.
    const mine = (data ?? [])
      .filter((o) => isOrderOwner(o, user))
      .map(({ user_id: _u, customer_email: _e, account_deleted_at: _d, ...o }) => o);
    return { data: mine };
  } catch (err) {
    return { error: friendlyError(err, "We couldn't load your orders. Please refresh and try again.") };
  }
}

export async function retryOrderItemsAction(orderItems) {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return { error: "Please sign in to continue." };

    if (!Array.isArray(orderItems) || orderItems.length === 0) {
      return { data: { available: [], unavailable: [] } };
    }

    const ids = orderItems.map((i) => i.id).filter(Boolean);
    const admin = createAdminClient();
    const { data: products, error } = await admin
      .from("products")
      .select("*") // includes is_hidden once that migration has run
      .in("id", ids);

    if (error) return { error: friendlyError(error) };

    const productMap = new Map((products ?? []).map((p) => [p.id, p]));
    const available = [];
    const unavailable = [];

    for (const item of orderItems) {
      const product = productMap.get(item.id);
      if (!product || product.is_hidden === true || product.stock <= 0) {
        unavailable.push(item.name || "Unknown item");
      } else {
        available.push({
          ...product,
          quantity: Math.min(item.quantity ?? 1, product.stock),
        });
      }
    }

    return { data: { available, unavailable } };
  } catch (err) {
    return { error: friendlyError(err, "We couldn't check these items right now. Please try again.") };
  }
}
