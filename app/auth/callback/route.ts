import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/auth";

/**
 * Completes sign-in for both flows:
 *   ?code=…                     OAuth (Google) and PKCE magic links
 *   ?token_hash=…&type=email    magic links from a custom email template
 * Then bootstraps the user's workspace (idempotent) and continues to `next`.
 */
export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const next = safeNext(url.searchParams.get("next"));
  const supabase = await createSupabaseServerClient();

  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;

  const { error } = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : tokenHash && type
      ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
      : { error: new Error("missing code") };
  if (error) return NextResponse.redirect(new URL("/login?error=link", url));

  const { data: { user } } = await supabase.auth.getUser();
  const ref = typeof user?.user_metadata?.referred_by === "string" ? user.user_metadata.referred_by : null;
  const name = (user?.user_metadata?.full_name as string | undefined) ?? "";
  await supabase.rpc("bootstrap_workspace", { p_name: name, p_ref_slug: ref });

  return NextResponse.redirect(new URL(next, url));
}
