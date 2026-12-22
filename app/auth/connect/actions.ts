"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";
import { PENDING_COOKIE, pendingLogin } from "@/lib/portal-login";

export async function connectPortalLogin() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/auth/connect");
  const wait = await pendingLogin();
  if (!wait) redirect("/auth/connect?problem=expired");

  const admin = createSupabaseAdminClient();
  const { error } = await admin.from("portal_links")
    .upsert({ portal_uid: wait.portal_uid, user_id: user.id, created_at: new Date().toISOString() }, { onConflict: "portal_uid" });
  if (error) redirect(`/auth/connect?problem=${error.code === "23505" ? "taken" : "unavailable"}`); // 23505: another login has this account
  await admin.from("portal_pending").delete().eq("token_hash", wait.token_hash);
  (await cookies()).delete(PENDING_COOKIE);
  redirect("/dashboard");
}

export async function skipPortalLogin() {
  const wait = await pendingLogin();
  if (wait) await createSupabaseAdminClient().from("portal_pending").delete().eq("token_hash", wait.token_hash);
  (await cookies()).delete(PENDING_COOKIE);
  redirect("/dashboard");
}
