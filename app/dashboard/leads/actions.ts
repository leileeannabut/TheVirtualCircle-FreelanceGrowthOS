"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/dashboard";
import { cents, EMAIL, failed, str, type ActionState } from "@/lib/actions";
import { readLeads, safeUrl } from "@/lib/csv";
import { STAGES } from "@/lib/stages";

function person(f: FormData) {
  const email = str(f, "email").toLowerCase(), value = str(f, "value"), linkedin = str(f, "linkedin_url", 400);
  if (email && !EMAIL.test(email)) return { error: "Check the email address." } as const;
  if (!email && !str(f, "first_name")) return { error: "Add a name or an email." } as const;
  if (value && cents(value) === null) return { error: "Write the deal value as a number." } as const;
  if (linkedin && !safeUrl(linkedin)) return { error: "Check the web address." } as const;
  const v = (k: string, max?: number) => str(f, k, max) || null;
  return { row: { first_name: v("first_name"), last_name: v("last_name"), title: v("title"), company_name: v("company_name"), email: email || null,
                  phone: v("phone"), linkedin_url: linkedin ? safeUrl(linkedin) : null, opener: v("opener", 500), est_value_cents: value ? cents(value) : null } } as const;
}

export async function addLead(_: ActionState, f: FormData): Promise<ActionState> {
  const { supabase, workspace } = await requireWorkspace();
  const p = person(f);
  if ("error" in p) return { error: p.error };
  if (p.row.email) {
    const { data } = await supabase.from("leads").select("id").eq("workspace_id", workspace.id).eq("email", p.row.email).limit(1);
    if (data?.length) return { error: "You already have someone with that email." };
  }
  const { error } = await supabase.from("leads").insert({ ...p.row, workspace_id: workspace.id, source: "manual" });
  if (error) return failed(error);
  revalidatePath("/dashboard/leads");
  return { ok: "Added." };
}

export async function importCsv(_: ActionState, f: FormData): Promise<ActionState> {
  const { supabase, workspace } = await requireWorkspace();
  const file = f.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose a CSV file." };
  if (file.size > 2_000_000) return { error: "That file is too big. Split it into smaller files." };
  const rows = readLeads(await file.text());
  if (!rows) return { error: "I can't find an email column. The first line needs a column named Email. From Excel or Google Sheets, save the file as CSV." };
  if (!rows.length) return { error: "There are no people with an email in that file." };
  if (rows.length > 1000) return { error: "Import up to 1,000 people at a time." };
  const { data, error } = await supabase.rpc("import_leads", { p_workspace: workspace.id, p_rows: rows });
  if (error) return failed(error);
  revalidatePath("/dashboard/leads");
  const skipped = rows.length - (data as number);
  return { ok: `${data} added.${skipped ? ` ${skipped} skipped because you already have them.` : ""}` };
}

export async function saveLead(id: string, _: ActionState, f: FormData): Promise<ActionState> {
  const { supabase } = await requireWorkspace();
  const p = person(f);
  if ("error" in p) return { error: p.error };
  const { error } = await supabase.from("leads").update(p.row).eq("id", id);
  if (error) return failed(error);
  revalidatePath("/dashboard/leads", "layout");
  return { ok: "Saved." };
}

export async function setStage(id: string, _: ActionState, f: FormData): Promise<ActionState> {
  const { supabase } = await requireWorkspace();
  const stage = str(f, "stage");
  if (!STAGES.some((s) => s.key === stage)) return { error: "Choose a stage." };
  const { error } = await supabase.from("leads").update({ stage, last_activity_at: new Date().toISOString() }).eq("id", id);
  if (error) return failed(error);
  revalidatePath("/dashboard", "layout");
  return { ok: "Moved." };
}

export async function addNote(id: string, _: ActionState, f: FormData): Promise<ActionState> {
  const { supabase, workspace, user } = await requireWorkspace();
  const body = str(f, "body", 4000);
  if (!body) return { error: "Write a note first." };
  const { error } = await supabase.from("lead_activities").insert({ workspace_id: workspace.id, lead_id: id, actor_id: user.id, kind: "note", body });
  if (error) return failed(error);
  await supabase.from("leads").update({ last_activity_at: new Date().toISOString() }).eq("id", id);
  revalidatePath(`/dashboard/leads/${id}`);
  return { ok: "Note added." };
}

export async function blockEmails(id: string): Promise<ActionState> {
  const { supabase, workspace } = await requireWorkspace();
  const { data: lead } = await supabase.from("leads").select("email").eq("id", id).maybeSingle();
  if (!lead?.email) return { error: "This person has no email." };
  const { error } = await supabase.from("suppressions").insert({ workspace_id: workspace.id, email: lead.email, reason: "manual" });
  if (error && error.code !== "23505") return failed(error);
  revalidatePath(`/dashboard/leads/${id}`);
  return { ok: "No more outreach emails go to this person." };
}

export async function deleteLead(id: string): Promise<ActionState> {
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.from("leads").delete().eq("id", id);
  if (error) return failed(error);
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard/leads");
}
