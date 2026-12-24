"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireWorkspace } from "@/lib/dashboard";
import { failed, UUID, type ActionState } from "@/lib/actions";

export async function newCampaign() {
  const { supabase, workspace } = await requireWorkspace();
  const [{ data: sf }, { data: box }] = await Promise.all([
    supabase.from("storefronts").select("id, timezone").eq("workspace_id", workspace.id).order("created_at").limit(1).maybeSingle(),
    supabase.from("mailboxes").select("id").eq("workspace_id", workspace.id).eq("is_active", true).limit(1).maybeSingle(),
  ]);
  const { data, error } = await supabase.from("campaigns")
    .insert({ workspace_id: workspace.id, storefront_id: sf?.id ?? null, mailbox_id: box?.id ?? null, timezone: sf?.timezone ?? "America/New_York", name: "New campaign" }).select("id").single();
  if (error) throw new Error(error.message);
  redirect(`/dashboard/outreach/${data.id}`);
}

const campaign = z.object({
  name: z.string().trim().min(1, "Give the campaign a name").max(120),
  mailbox_id: z.string(), timezone: z.string().max(60),
  send_days: z.array(z.number().int().min(0).max(6)).min(1, "Choose at least one day"),
  from: z.number().int().min(0).max(1380), to: z.number().int().min(60).max(1440),
  daily_cap: z.number().int().min(1).max(50),
  steps: z.array(z.object({ subject: z.string().trim().max(200), body: z.string().trim().min(1, "Every email needs a message").max(8000), delay_days: z.number().int().min(0).max(60) })).min(1).max(8),
}).refine((c) => c.to > c.from, "The end time must be after the start time");

export async function saveCampaign(id: string, _: ActionState, f: FormData): Promise<ActionState> {
  const { supabase } = await requireWorkspace();
  let raw: unknown;
  try { raw = JSON.parse(String(f.get("campaign"))); } catch { return { error: "That didn't work. Please try again." }; }
  const p = campaign.safeParse(raw);
  if (!p.success) return { error: p.error.issues[0]!.message };
  const { error } = await supabase.rpc("save_campaign", { p_campaign: id, p: p.data });
  if (error) return failed(error);
  revalidatePath("/dashboard/outreach", "layout");
  return { ok: "Saved." };
}

export async function setCampaignStatus(id: string, status: "active" | "paused" | "archived"): Promise<ActionState> {
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.from("campaigns").update({ status }).eq("id", id);
  if (error) return failed(error);
  revalidatePath("/dashboard", "layout");
  if (status === "archived") redirect("/dashboard/outreach");
  return { ok: status === "active" ? "Running." : "Paused." };
}

export async function addPeople(id: string, _: ActionState, f: FormData): Promise<ActionState> {
  const { supabase } = await requireWorkspace();
  const leads = f.getAll("lead").map(String).filter((x) => UUID.test(x));
  if (!leads.length) return { error: "Choose at least one person." };
  const { data, error } = await supabase.rpc("enroll_leads", { p_campaign: id, p_leads: leads });
  if (error) return failed(error);
  revalidatePath(`/dashboard/outreach/${id}`);
  return { ok: `${data} added.` };
}

/** "Stop" and "Continue" for one person. */
export async function setEnrollment(id: string, active: boolean): Promise<ActionState> {
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.from("campaign_enrollments").update(active ? { status: "active", next_run_at: new Date().toISOString() } : { status: "paused" })
    .eq("id", id).in("status", ["active", "paused"]);
  if (error) return failed(error);
  revalidatePath("/dashboard/outreach", "layout");
  return {};
}

export async function markReplied(leadId: string): Promise<ActionState> {
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.from("leads").update({ stage: "replied", last_activity_at: new Date().toISOString() }).eq("id", leadId).in("stage", ["new", "contacted"]);
  if (error) return failed(error);
  revalidatePath("/dashboard", "layout");
  return {};
}

export async function disconnectMailbox(id: string): Promise<ActionState> {
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.rpc("disconnect_mailbox", { p_mailbox: id });
  if (error) return failed(error);
  revalidatePath("/dashboard/outreach", "layout");
  return { ok: "Disconnected." };
}
