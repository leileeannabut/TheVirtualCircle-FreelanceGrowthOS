import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { requireWorkspace } from "@/lib/dashboard";
import { gmailReady } from "@/lib/features";
import { appUrl, protocol } from "@/lib/hosts";
import { GMAIL_SCOPE } from "@/lib/outreach";

/** Sends the VA to Google to allow sending from their own Gmail. */
export async function POST() {
  const { workspace } = await requireWorkspace();
  if (!gmailReady() || workspace.plan_tier === "free") return NextResponse.redirect(appUrl("/dashboard/outreach"), 303);
  const state = randomBytes(18).toString("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: appUrl("/dashboard/outreach/callback"), response_type: "code",
    scope: `openid email ${GMAIL_SCOPE}`, access_type: "offline", prompt: "consent select_account", state,
  }).toString();
  const res = NextResponse.redirect(url, 303);
  res.cookies.set("tvc_google", `${state}.${workspace.id}`, { httpOnly: true, sameSite: "lax", secure: protocol === "https", path: "/dashboard/outreach", maxAge: 600 });
  return res;
}
