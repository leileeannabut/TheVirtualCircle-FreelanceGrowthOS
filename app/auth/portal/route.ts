import { NextResponse } from "next/server";
import { STATE_COOKIE, cookieOptions, newToken, portalLaunchUrl } from "@/lib/portal-login";

export const dynamic = "force-dynamic";

/** "Sign in with The Virtual Circle": see lib/portal-login.ts. */
export async function GET() {
  const state = newToken();
  const res = NextResponse.redirect(portalLaunchUrl(state));
  res.cookies.set(STATE_COOKIE, state, cookieOptions(600));
  res.headers.set("Cache-Control", "no-store");
  return res;
}
