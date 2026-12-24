"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireWorkspace } from "@/lib/dashboard";
import { bid, variantContentSchema } from "@/lib/funnels/blocks";
import { failed, str, type ActionState } from "@/lib/actions";
import { getTemplate } from "@/lib/funnels/templates";

/** One-click launch from a template (draft). Personalised with the VA's name. */
export async function createFunnelFromTemplate(formData: FormData) {
  const { supabase, workspace } = await requireWorkspace();
  const template = getTemplate(String(formData.get("template")));
  if (!template) throw new Error("Unknown template");

  const { data: sf } = await supabase.from("storefronts").select("id, display_name")
    .eq("workspace_id", workspace.id).order("created_at").limit(1).maybeSingle();
  if (!sf) redirect("/dashboard/storefront?notice=create-storefront-first");

  const firstName = sf.display_name.split(" ")[0] ?? sf.display_name;
  const fill = (v: unknown): unknown =>
    typeof v === "string" ? v.replaceAll("{{va_name}}", sf.display_name).replaceAll("{{va_first_name}}", firstName)
    : Array.isArray(v) ? v.map(fill)
    : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)]))
    : v;

  const payload = {
    slug: template.key, name: template.name, goal: template.goal, template_key: template.key,
    steps: template.steps.map((s) => ({
      kind: s.kind, slug: s.slug, name: s.name, settings: s.settings ?? {},
      content: { blocks: s.blocks.map((b) => ({ id: bid(), ...(fill(b) as object) })) },
    })),
  };
  const { data: id, error } = await supabase.rpc("create_funnel", { p_storefront: sf.id, p_payload: payload });
  if (error) throw new Error(`create_funnel: ${error.message}`);
  revalidatePath("/dashboard/funnels");
  redirect(`/dashboard/funnels/${id}`);
}

export async function setFunnelStatus(funnelId: string, status: "draft" | "published" | "archived") {
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.from("funnels").update({ status }).eq("id", z.uuid().parse(funnelId));
  revalidatePath(`/dashboard/funnels/${funnelId}`);
  if (error) redirect(`/dashboard/funnels/${funnelId}?error=${encodeURIComponent(error.code === "P0001" ? error.message : "Could not update status")}`);
}

export type SaveResult = { ok: true } | { ok: false; message: string };

export async function saveVariantContent(variantId: string, content: unknown): Promise<SaveResult> {
  const { supabase } = await requireWorkspace();
  const parsed = variantContentSchema.safeParse(content);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, message: `Block ${Number(issue?.path[1] ?? 0) + 1}: ${issue?.message ?? "invalid content"}` };
  }
  const { error } = await supabase.from("funnel_step_variants").update({ content: parsed.data }).eq("id", z.uuid().parse(variantId));
  return error ? { ok: false, message: "Save failed — please retry." } : { ok: true };
}

/** Start an A/B test: duplicate variant A as B and split traffic 50/50 (Growth+; enforced in SQL). */
export async function startAbTest(stepId: string, funnelId: string): Promise<SaveResult> {
  const { supabase } = await requireWorkspace();
  const { data: a } = await supabase.from("funnel_step_variants").select("id, workspace_id, content")
    .eq("step_id", stepId).eq("label", "A").single();
  if (!a) return { ok: false, message: "Variant A not found" };
  const { error } = await supabase.from("funnel_step_variants")
    .insert({ workspace_id: a.workspace_id, step_id: stepId, label: "B", weight: 50, content: a.content });
  if (error) return { ok: false, message: error.code === "P0001" ? error.message : "Could not start test" };
  await supabase.from("funnel_step_variants").update({ weight: 50 }).eq("id", a.id);
  revalidatePath(`/dashboard/funnels/${funnelId}`);
  return { ok: true };
}

/** End a test: the winner takes 100% of traffic, the others are paused (history kept). */
export async function declareWinner(stepId: string, winnerId: string, funnelId: string) {
  const { supabase } = await requireWorkspace();
  await supabase.from("funnel_step_variants").update({ weight: 0, is_active: false }).eq("step_id", stepId).neq("id", winnerId);
  await supabase.from("funnel_step_variants").update({ weight: 100, is_active: true }).eq("id", winnerId);
  revalidatePath(`/dashboard/funnels/${funnelId}`);
}

/** Which campaign people from this funnel join. */
export async function setNurture(funnelId: string, _: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireWorkspace();
  const { error } = await supabase.from("funnels").update({ nurture_campaign_id: str(formData, "campaign") || null }).eq("id", funnelId);
  if (error) return failed(error);
  revalidatePath(`/dashboard/funnels/${funnelId}`);
  return { ok: "Saved." };
}
