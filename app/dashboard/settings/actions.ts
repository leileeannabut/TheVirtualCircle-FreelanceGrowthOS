"use server";

import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/dashboard";
import { failed, str, type ActionState } from "@/lib/actions";
import { addHostname, hasVerificationRecord, removeHostname } from "@/lib/domains";
import { domainsReady } from "@/lib/features";
import { ROOT_DOMAIN } from "@/lib/hosts";
import { PLANS } from "@/lib/plans";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export async function saveBusiness(_: ActionState, f: FormData): Promise<ActionState> {
  const { supabase, workspace } = await requireWorkspace();
  const name = str(f, "name", 120);
  if (!name) return { error: "Add a name." };
  const { data, error } = await supabase.from("workspaces").update({ name, business_address: str(f, "address", 300) || null, payment_details: str(f, "payment", 2000) || null }).eq("id", workspace.id).select("id");
  if (error) return failed(error);
  if (!data.length) return { error: "Only owners and admins can change this." };
  revalidatePath("/dashboard", "layout");
  return { ok: "Saved." };
}

export async function addDomain(storefront: string, _: ActionState, f: FormData): Promise<ActionState> {
  const { supabase, workspace } = await requireWorkspace();
  if (!domainsReady() || !PLANS[workspace.plan_tier].customDomain) return { error: "You cannot connect a domain right now." };
  const hostname = str(f, "hostname").toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(hostname)) return { error: "Write it like hire.yourname.com" };
  if (hostname.startsWith("www.")) return { error: "Use another word than www, for example hire.yourname.com" };
  if (hostname === ROOT_DOMAIN || hostname.endsWith(`.${ROOT_DOMAIN}`) || hostname.endsWith(".workers.dev")) return { error: "Use an address you own." };
  const { error } = await supabase.from("custom_domains").insert({ workspace_id: workspace.id, storefront_id: storefront, hostname });
  if (error) return error.code === "23505" ? { error: "That address is already used." } : failed(error);
  revalidatePath("/dashboard/settings");
  return { ok: "Added. Now add the two records below." };
}

export async function checkDomain(id: string): Promise<ActionState> {
  const { supabase, workspace } = await requireWorkspace();
  if (!domainsReady() || !PLANS[workspace.plan_tier].customDomain) return { error: "You cannot connect a domain right now." };
  const { data: d } = await supabase.from("custom_domains").select("id, hostname, verification_token, cf_hostname_id").eq("id", id).maybeSingle();
  if (!d) return { error: "Domain not found." };
  const admin = createSupabaseAdminClient();
  await admin.from("custom_domains").update({ last_checked_at: new Date().toISOString() }).eq("id", id);
  if (!(await hasVerificationRecord(d.hostname, d.verification_token))) return { error: "The TXT record is not there yet. New records can take an hour, so check again later." };
  const cf = d.cf_hostname_id ?? (await addHostname(d.hostname));
  if (!cf) return { error: "We found your record, but could not switch the address on. Please try again later." };
  const { error } = await admin.from("custom_domains").update({ status: "verified", verified_at: new Date().toISOString(), cf_hostname_id: cf }).eq("id", id);
  if (error) return failed(error);
  revalidatePath("/dashboard", "layout");
  return { ok: "Connected. The secure certificate can take a few minutes." };
}

export async function removeDomain(id: string): Promise<ActionState> {
  const { supabase } = await requireWorkspace();
  const { data: d, error } = await supabase.from("custom_domains").delete().eq("id", id).select("cf_hostname_id").maybeSingle();
  if (error) return failed(error);
  if (d?.cf_hostname_id && domainsReady()) await removeHostname(d.cf_hostname_id).catch((e) => console.error("remove hostname", e));
  revalidatePath("/dashboard", "layout");
  return { ok: "Removed." };
}
