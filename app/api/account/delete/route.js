import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { requireUserApi } from "@/lib/api-auth";
import { deleteUserAccount } from "@/lib/account-deletion";

/**
 * POST /api/account/delete
 * Permanently deletes the signed-in customer's account. Used by the mobile
 * app (Apple requires in-app account deletion); the website uses
 * deleteAccountAction, which runs the same deleteUserAccount().
 *
 * Bearer token only: the app sends its Supabase access token. Refusing
 * cookie-only requests means another site can't trigger a deletion from a
 * signed-in browser.
 */
export async function POST() {
  const authHeader = (await headers()).get("authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return NextResponse.json(
      { success: false, message: "Please sign in to continue." },
      { status: 401 },
    );
  }

  const { user, response } = await requireUserApi();
  if (response) return response;

  try {
    const { error } = await deleteUserAccount(user.id, user.email);
    if (error) {
      console.error("Account deletion failed:", error.message);
      return NextResponse.json(
        { success: false, message: "We couldn't delete your account. Please contact us and we'll help." },
        { status: 500 },
      );
    }
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Account deletion failed:", err?.message);
    return NextResponse.json(
      { success: false, message: "We couldn't delete your account. Please contact us and we'll help." },
      { status: 500 },
    );
  }
}
