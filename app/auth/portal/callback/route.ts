import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";
import { appUrl } from "@/lib/hosts";
import { PENDING_COOKIE, PENDING_SECONDS, STATE_COOKIE, askPortal, cookieOptions, hashToken, newToken, spendTicket } from "@/lib/portal-login";

export async function GET(req: NextRequest) {
  const go = (path: string) => {
    const res = NextResponse.redirect(new URL(appUrl(path)));
    res.cookies.set(STATE_COOKIE, "", cookieOptions(0));
    res.headers.set("Cache-Control", "no-store");
    res.headers.set("Referrer-Policy", "no-referrer");
    return res;
  };
  const ticket = req.nextUrl.searchParams.get("ticket") ?? "";
  const state = req.cookies.get(STATE_COOKIE)?.value;
  if (!state || state !== req.nextUrl.searchParams.get("state") || !ticket || ticket.length > 3000) return go("/auth/connect?problem=expired");

  const who = await askPortal(ticket);
  if ("problem" in who) return go(`/auth/connect?problem=${who.problem}`);

  try {
    if (!(await spendTicket(ticket))) return go("/auth/connect?problem=expired");
    const admin = createSupabaseAdminClient();
    const { data: link, error } = await admin.from("portal_links").select("user_id").eq("portal_uid", who.uid).maybeSingle();
    if (error) throw new Error(error.message);

    if (link) {
      // A one-time sign-in token for that very account, used here at once: no email is sent.
      const { data: found } = await admin.auth.admin.getUserById(link.user_id as string);
      if (!found.user?.email) return go("/auth/connect?problem=unavailable");
      const { data: made, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email: found.user.email });
      if (linkError || made.user?.id !== link.user_id) throw new Error(linkError?.message ?? "another account answered");
      const supabase = await createSupabaseServerClient();
      const { error: signInError } = await supabase.auth.verifyOtp({ token_hash: made.properties.hashed_token, type: "email" });
      if (signInError) throw new Error(signInError.message);
      return go("/dashboard");
    }

    // The first time: remember who the Portal says this is, until they sign in here and connect the two.
    const token = newToken();
    const { error: waitError } = await admin.from("portal_pending").insert({
      token_hash: hashToken(token), portal_uid: who.uid, name: who.name, expires_at: new Date(Date.now() + PENDING_SECONDS * 1000).toISOString(),
    });
    if (waitError) throw new Error(waitError.message);
    const res = go("/auth/connect");
    res.cookies.set(PENDING_COOKIE, token, cookieOptions(PENDING_SECONDS));
    return res;
  } catch (e) {
    console.error("portal sign-in failed", e);
    return go("/auth/connect?problem=unavailable");
  }
}
