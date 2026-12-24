"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/dashboard";
import { cents, clientUrl, EMAIL, failed, str, type ActionState } from "@/lib/actions";
import { safeUrl } from "@/lib/csv";
import { newToken } from "@/lib/secrets";

const refresh = () => revalidatePath("/dashboard/clients", "layout");

export async function addClient(_: ActionState, f: FormData): Promise<ActionState> {
  const { supabase, workspace } = await requireWorkspace();
  const name = str(f, "name"), email = str(f, "email").toLowerCase();
  if (!name || !EMAIL.test(email)) return { error: "Add a name and an email." };
  const { data: sf } = await supabase.from("storefronts").select("id").eq("workspace_id", workspace.id).order("created_at").limit(1).maybeSingle();
  const { data, error } = await supabase.from("clients").insert({ workspace_id: workspace.id, storefront_id: sf?.id ?? null, primary_contact_name: name, primary_email: email, company_name: str(f, "company") || null }).select("id").single();
  if (error) return error.code === "23505" ? { error: "You already have a client with that email." } : failed(error);
  refresh();
  redirect(`/dashboard/clients/${data.id}`);
}

export async function addWork(client: string, _: ActionState, f: FormData): Promise<ActionState> {
  const { supabase, workspace } = await requireWorkspace();
  const hours = str(f, "hours") ? Number(str(f, "hours")) : null, rate = str(f, "rate") ? cents(str(f, "rate")) : undefined;
  if ((hours !== null && !(hours > 0 && hours < 1000)) || rate === null) return { error: "Check the numbers." };
  const { error } = await supabase.from("engagements").insert({ workspace_id: workspace.id, client_id: client, service_package_id: str(f, "package") || null, retainer_hours_per_month: hours, hourly_rate_cents: rate ?? null, starts_on: new Date().toISOString().slice(0, 10) });
  if (error) return failed(error);
  refresh();
  return { ok: "Added." };
}
export async function saveWork(id: string, _: ActionState, f: FormData): Promise<ActionState> {
  const { supabase } = await requireWorkspace();
  const hours = str(f, "hours") ? Number(str(f, "hours")) : null, rate = str(f, "rate") ? cents(str(f, "rate")) : undefined, status = str(f, "status");
  if ((hours !== null && !(hours > 0 && hours < 1000)) || rate === null || !["active", "paused", "ended"].includes(status)) return { error: "Check the numbers." };
  const { error } = await supabase.from("engagements").update({ retainer_hours_per_month: hours, hourly_rate_cents: rate ?? null, status }).eq("id", id);
  if (error) return failed(error);
  refresh();
  return { ok: "Saved." };
}

export async function logTime(engagement: string, _: ActionState, f: FormData): Promise<ActionState> {
  const { supabase, workspace, user } = await requireWorkspace();
  const minutes = Math.round((Number(str(f, "h") || 0)) * 60 + Number(str(f, "m") || 0)), day = str(f, "day"), description = str(f, "what", 500);
  if (!(minutes > 0 && minutes <= 1440)) return { error: "Write the time, up to 24 hours." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !description) return { error: "Add the day and what you did." };
  const { error } = await supabase.from("time_entries").insert({ workspace_id: workspace.id, engagement_id: engagement, user_id: user.id, worked_on: day, minutes, description });
  if (error) return failed(error);
  refresh();
  return { ok: "Logged." };
}
export async function addTask(engagement: string, _: ActionState, f: FormData): Promise<ActionState> {
  const { supabase, workspace } = await requireWorkspace();
  const title = str(f, "title"), url = str(f, "url", 500);
  if (!title) return { error: "Give the task a name." };
  if (url && !safeUrl(url)) return { error: "Check the web address." };
  const { error } = await supabase.from("deliverables").insert({ workspace_id: workspace.id, engagement_id: engagement, title, due_on: str(f, "due") || null, link_url: safeUrl(url), visible_to_client: f.get("hidden") !== "on" });
  if (error) return failed(error);
  refresh();
  return { ok: "Added." };
}
export async function setTask(id: string, _: ActionState, f: FormData): Promise<ActionState> {
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.from("deliverables").update({ status: str(f, "status") }).eq("id", id);
  if (error) return failed(error);
  refresh();
  return {};
}
export async function addLink(engagement: string, _: ActionState, f: FormData): Promise<ActionState> {
  const { supabase, workspace } = await requireWorkspace();
  const label = str(f, "label", 120), url = safeUrl(str(f, "url", 500));
  if (!label || !url) return { error: "Add a name and a web address." };
  const { error } = await supabase.from("shared_links").insert({ workspace_id: workspace.id, engagement_id: engagement, label, url });
  if (error) return failed(error);
  refresh();
  return { ok: "Added." };
}
export async function removeRow(table: "time_entries" | "deliverables" | "shared_links", id: string): Promise<ActionState> {
  if (!["time_entries", "deliverables", "shared_links"].includes(table)) return { error: "That didn't work." };
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.from(table).delete().eq("id", id);
  if (error) return failed(error);
  refresh();
  return {};
}

export async function createInvoice(client: string, _: ActionState, f: FormData): Promise<ActionState> {
  const { supabase } = await requireWorkspace();
  const what = f.getAll("line_what").map(String), qty = f.getAll("line_qty").map(String), price = f.getAll("line_price").map(String);
  const lines = [];
  for (let i = 0; i < Math.min(what.length, 30); i++) {
    if (!what[i]!.trim() && !price[i]!.trim()) continue;
    const quantity = Number(qty[i] || 1), unit_cents = cents(price[i]!.trim() || "x");
    if (!what[i]!.trim() || !(quantity > 0 && quantity < 100000) || unit_cents === null) return { error: `Check line ${i + 1}.` };
    lines.push({ description: what[i]!.trim().slice(0, 300), quantity, unit_cents });
  }
  const bill = f.get("bill_hours") === "on";
  const { data, error } = await supabase.rpc("create_invoice", { p_client: client, p: { kind: bill ? "hourly" : "one_off", currency: /^[a-z]{3}$/i.test(str(f, "currency")) ? str(f, "currency") : "USD", due_date: str(f, "due"), note: str(f, "note", 1000), engagement_id: str(f, "engagement"), bill_hours: bill, lines } });
  if (error) return failed(error);
  refresh();
  redirect(`/dashboard/invoices/${data}`);
}
export async function setInvoice(id: string, status: "open" | "paid" | "void"): Promise<ActionState> {
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.rpc("set_invoice_status", { p_invoice: id, p_status: status });
  if (error) return failed(error);
  revalidatePath("/dashboard", "layout");
  return {};
}

export async function portalLink(client: string): Promise<ActionState> {
  const { supabase, workspace } = await requireWorkspace();
  const { token, hash } = newToken();
  const { error } = await supabase.rpc("set_portal_link", { p_client: client, p_token_hash: hash });
  if (error) return failed(error);
  return { ok: "Ready. Any older portal link has stopped working.", link: await clientUrl(supabase, workspace, `/portal/${token}`) };
}
export async function closePortal(client: string): Promise<ActionState> {
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.rpc("set_portal_link", { p_client: client, p_token_hash: null });
  if (error) return failed(error);
  refresh();
  return { ok: "The portal is closed." };
}
