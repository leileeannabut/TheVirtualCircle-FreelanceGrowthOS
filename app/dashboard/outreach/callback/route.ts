import { NextResponse, type NextRequest } from "next/server";
import { requireWorkspace } from "@/lib/dashboard";
import { appUrl } from "@/lib/hosts";
import { GMAIL_SCOPE } from "@/lib/outreach";
import { encrypt } from "@/lib/secrets";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export async function GET(req: NextRequest) {
  const back = (r: string) => {
    const res = NextResponse.redirect(appUrl(`/dashboard/outreach?gmail=${r}`));
    res.cookies.set("tvc_google", "", { path: "/dashboard/outreach", maxAge: 0 });
    return res;
  };
  const { user, workspace } = await requireWorkspace();
  const q = req.nextUrl.searchParams, code = q.get("code"), state = q.get("state");
  if (!code || !state || req.cookies.get("tvc_google")?.value !== `${state}.${workspace.id}`) return back("cancelled");

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!,
                                redirect_uri: appUrl("/dashboard/outreach/callback"), grant_type: "authorization_code" }),
  });
  const t = (await res.json()) as { refresh_token?: string; id_token?: string; scope?: string };
  if (!res.ok || !t.refresh_token || !t.id_token) return back("failed");
  if (!t.scope?.split(" ").includes(GMAIL_SCOPE)) return back("scope"); // the VA left the "send email" box empty
  // Straight from Google over HTTPS, so the token's own signature needs no second check.
  const { email } = JSON.parse(Buffer.from(t.id_token.split(".")[1]!, "base64url").toString()) as { email?: string };
  if (!email) return back("failed");
  const { data: sf } = await createSupabaseAdminClient().from("storefronts").select("display_name").eq("workspace_id", workspace.id).order("created_at").limit(1).maybeSingle();
  const { error } = await createSupabaseAdminClient().rpc("connect_mailbox", {
    p_workspace: workspace.id, p_email: email, p_name: sf?.display_name ?? user.user_metadata?.full_name ?? null, p_secret: encrypt("gmail", t.refresh_token),
  });
  if (error) console.error("connect_mailbox", error.message);
  return back(error ? "failed" : "connected");
}
