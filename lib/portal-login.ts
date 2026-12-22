import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * "Sign in with The Virtual Circle": open an account here with a VA Bootcamp (LMS Portal) login.
 *
 *   /auth/portal            keeps a random state in a cookie and sends the person to the Portal
 *   /auth/portal/callback   gets them back with a signed ticket and that same state
 *   /auth/connect           the first time only: signed in here the usual way, they connect the two
 *
 * The state ties a ticket to the browser that asked for it, and each ticket works once. A matching email
 * is never enough to open an account, because the Portal does not confirm addresses.
 */
const PORTAL_URL = (process.env.PORTAL_URL || "https://thevirtualcirclelms.thevirtualcircle.workers.dev").replace(/\/+$/, "");
const SITE = "growthos"; // the name the Portal's tickets for this site carry
export const STATE_COOKIE = "tvc_portal_state";
export const PENDING_COOKIE = "tvc_portal_pending";
export const PENDING_SECONDS = 60 * 60;

export const cookieOptions = (maxAge: number) => ({
  httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/", maxAge,
});
export const newToken = () => randomBytes(32).toString("hex");
export const hashToken = (value: string) => createHash("sha256").update(value).digest("hex");
export const portalLaunchUrl = (state: string) => `${PORTAL_URL}/api/launch?tool=${SITE}&state=${state}`;

export type PortalProblem = "expired" | "account" | "unavailable";
type PortalPerson = { uid: string; name: string };

/** Asks the Portal who a ticket is for. */
export async function askPortal(ticket: string): Promise<PortalPerson | { problem: PortalProblem }> {
  try {
    const res = await fetch(`${PORTAL_URL}/api/verify-ticket`, {
      method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticket, site: SITE }), signal: AbortSignal.timeout(10_000),
    });
    const who = (await res.json()) as { ok?: boolean; uid?: string; name?: string; code?: string };
    if (who.ok === true && who.uid) return { uid: String(who.uid), name: String(who.name ?? "").slice(0, 120) };
    return { problem: res.status >= 500 ? "unavailable" : who.code === "account" ? "account" : "expired" };
  } catch (e) {
    console.error("portal check failed", e);
    return { problem: "unavailable" };
  }
}

/** Spends a ticket. False when it was already used. */
export async function spendTicket(ticket: string) {
  const admin = createSupabaseAdminClient();
  const now = new Date().toISOString();
  await Promise.all([
    admin.from("portal_tickets").delete().lt("expires_at", now),
    admin.from("portal_pending").delete().lt("expires_at", now),
  ]);
  const { error } = await admin.from("portal_tickets").insert({
    ticket_hash: hashToken(ticket), expires_at: new Date(Date.now() + 60 * 60_000).toISOString(),
  });
  if (error && error.code !== "23505") throw new Error(error.message); // 23505: the ticket is there already
  return !error;
}

/** The Portal login waiting to be connected in this browser, if any. */
export async function pendingLogin() {
  const token = (await cookies()).get(PENDING_COOKIE)?.value;
  if (!token) return null;
  const { data } = await createSupabaseAdminClient().from("portal_pending").select("token_hash, portal_uid, name")
    .eq("token_hash", hashToken(token)).gt("expires_at", new Date().toISOString()).maybeSingle();
  return data as { token_hash: string; portal_uid: string; name: string } | null;
}
