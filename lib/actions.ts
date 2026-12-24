import "server-only";
import { headers } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { protocol, ROOT_DOMAIN } from "@/lib/hosts";
import { PLANS, type PlanTier } from "@/lib/plans";
import { keyed } from "@/lib/secrets";

/** What a form gets back. "link" is a private link, shown once. */
export type ActionState = { ok?: string; error?: string; link?: string };

/** Our own rules (P0001) are written for people. Anything else is not. */
export const failed = (e: { code?: string; message: string }, other = "That didn't work. Please try again."): ActionState => {
  if (e.code !== "P0001") console.error(e.code, e.message);
  return { error: e.code === "P0001" ? e.message.replace(/^active (\w+) limit \((\d+)\) reached.*/, "Your plan allows $2 active $1 at a time. Upgrade under Billing for more.") : other };
};
export const str = (f: FormData, k: string, max = 200) => String(f.get(k) ?? "").trim().slice(0, max);
export const cents = (v: string) => { const n = Math.round(Number(v.replace(/[,\s$]/g, "")) * 100); return Number.isFinite(n) && n >= 0 && n < 2e9 ? n : null; };
export const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** For the signing record: a scrambled address (never the address itself) and the browser. */
export async function visitor() {
  const h = await headers();
  const ip = h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  return { ip: keyed("ip", ip), ua: h.get("user-agent") ?? "" };
}

/** Links for clients use the VA's own address when there is one. */
export async function clientUrl(supabase: SupabaseClient, workspace: { id: string; plan_tier: PlanTier }, path: string) {
  const { data } = PLANS[workspace.plan_tier].customDomain
    ? await supabase.from("custom_domains").select("hostname").eq("workspace_id", workspace.id).eq("status", "verified").order("created_at").limit(1).maybeSingle()
    : { data: null };
  return data ? `https://${data.hostname}${path}` : `${protocol}://${ROOT_DOMAIN}${path}`;
}
