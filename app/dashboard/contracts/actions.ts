"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/dashboard";
import { cents, clientUrl, failed, str, visitor, type ActionState } from "@/lib/actions";
import { CONSENT, INTENT } from "@/lib/esign";
import { newToken } from "@/lib/secrets";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export async function saveContract(id: string | null, _: ActionState, f: FormData): Promise<ActionState> {
  const { supabase, workspace } = await requireWorkspace();
  const deposit = cents(str(f, "deposit") || "0");
  if (deposit === null) return { error: "Write the deposit as a number." };
  const { data, error } = await supabase.rpc("save_contract", { p_workspace: workspace.id, p_contract: id, p: {
    title: str(f, "title"), body: String(f.get("body") ?? "").replace(/\r\n/g, "\n"), signer_name: str(f, "signer_name", 120), signer_email: str(f, "signer_email"),
    deposit_cents: deposit, currency: str(f, "currency", 3) || "USD", lead_id: str(f, "lead_id"), service_package_id: str(f, "service_package_id"),
  } });
  if (error) return failed(error);
  revalidatePath("/dashboard", "layout");
  if (!id) redirect(`/dashboard/contracts/${data}`);
  return { ok: "Saved." };
}

export async function signAndSend(id: string, sha256: string, _: ActionState, f: FormData): Promise<ActionState> {
  const { supabase, workspace, user } = await requireWorkspace();
  if (f.get("agree") !== "on") return { error: "Tick the box to agree to sign electronically." };
  const { data: mine } = await supabase.from("contracts").select("id").eq("id", id).maybeSingle();
  if (!mine) return { error: "Contract not found." };
  const { ip, ua } = await visitor(), { token, hash } = newToken();
  const { error } = await createSupabaseAdminClient().rpc("sign_and_send_contract", {
    p_contract: id, p_user: user.id, p_name: str(f, "name", 120), p_sha: sha256, p_token_hash: hash, p_consent: CONSENT, p_intent: INTENT, p_ip: ip, p_ua: ua });
  if (error) return failed(error);
  // The page is not refreshed here: the private link is on this screen, and it is shown only once.
  return { ok: "Signed by you. Now send this link to your client.", link: await clientUrl(supabase, workspace, `/sign/${token}`) };
}

export async function newLink(id: string): Promise<ActionState> {
  const { supabase, workspace } = await requireWorkspace();
  const { token, hash } = newToken();
  const { error } = await supabase.rpc("renew_contract_link", { p_contract: id, p_token_hash: hash });
  if (error) return failed(error);
  return { ok: "The old link no longer works.", link: await clientUrl(supabase, workspace, `/sign/${token}`) };
}

async function change(fn: "void_contract" | "mark_deposit_paid", id: string, ok: string): Promise<ActionState> {
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.rpc(fn, { p_contract: id });
  if (error) return failed(error);
  revalidatePath("/dashboard", "layout");
  return { ok };
}
export async function cancelContract(id: string) { return change("void_contract", id, "Cancelled."); }
export async function depositReceived(id: string) { return change("mark_deposit_paid", id, "Marked as received."); }

/** Off the active list, so it no longer counts toward the plan. Nothing is deleted. */
export async function archiveContract(id: string): Promise<ActionState> {
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.from("contracts").update({ archived_at: new Date().toISOString() }).eq("id", id);
  if (error) return failed(error);
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard/contracts");
}

export async function saveTemplate(id: string | null, _: ActionState, f: FormData): Promise<ActionState> {
  const { supabase, workspace } = await requireWorkspace();
  const name = str(f, "name", 120), body = String(f.get("body") ?? "").replace(/\r\n/g, "\n").slice(0, 60000);
  if (!name || !body.trim()) return { error: "Add a name and the text." };
  const { error } = id ? await supabase.from("document_templates").update({ name, body_markdown: body }).eq("id", id)
    : await supabase.from("document_templates").insert({ workspace_id: workspace.id, kind: "custom", name, body_markdown: body });
  if (error) return failed(error);
  revalidatePath("/dashboard/contracts", "layout");
  return { ok: "Saved." };
}
export async function deleteTemplate(id: string): Promise<ActionState> {
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.from("document_templates").delete().eq("id", id);
  if (error) return error.code === "23503" ? { error: "A contract uses this template." } : failed(error);
  revalidatePath("/dashboard/contracts", "layout");
  return { ok: "Deleted." };
}
