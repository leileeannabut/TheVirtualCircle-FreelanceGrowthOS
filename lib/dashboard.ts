import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { PlanTier } from "@/lib/plans";

export const ACTIVE_WORKSPACE_COOKIE = "tvc_ws";

export type LeadStage = "new" | "contacted" | "replied" | "discovery_call" | "proposal_sent" | "closed_won" | "closed_lost";
export type ContractStatus = "draft" | "sent" | "viewed" | "partially_signed" | "signed";

export interface DashboardOverview {
  workspace: { id: string; name: string; plan_tier: PlanTier; subscription_status: string };
  plan: { tier: PlanTier; name: string; lead_credits_monthly: number; emails_monthly: number;
          active_campaigns_limit: number | null; ai_generations_monthly: number | null;
          active_contracts_limit: number | null; connect_fee_bps: number };
  credits: { monthly: number; rollover: number } | null;
  usage: { period_start: string; period_end: string; lead_quota: number; leads_used: number;
           email_quota: number; emails_sent: number; ai_quota: number | null; ai_generations_used: number } | null;
  drips: { released: number; next_release_at: string | null; next_amount: number | null } | null;
  pipeline: Partial<Record<LeadStage, number>>;
  pipeline_value_cents: number;
  views: { last30: number; prev30: number; from_outreach: number };
  views_daily: { day: string; views: number }[];
  active_campaigns: number;
  active_contracts: number;
  upcoming_bookings: number;
  contracts: { id: string; title: string; status: ContractStatus; deposit_amount_cents: number; currency: string;
               deposit_paid_at: string | null; sent_at: string | null; updated_at: string; counterparty: string | null }[];
}

/** Authenticated user + the workspace they're acting in (cookie-selected, else first membership). */
export const requireWorkspace = cache(async () => {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/dashboard");

  const { data: memberships } = await supabase
    .from("workspace_members")
    .select("role, workspace:workspaces(id, name, plan_tier, onboarding_completed_at)")
    .eq("user_id", user.id);

  type Ws = { id: string; name: string; plan_tier: PlanTier; onboarding_completed_at: string | null };
  const list = (memberships ?? [])
    .map((m) => ({ role: m.role as string, workspace: (Array.isArray(m.workspace) ? m.workspace[0] : m.workspace) as Ws | null }))
    .filter((m): m is { role: string; workspace: Ws } => !!m.workspace);
  if (list.length === 0) redirect("/onboarding");

  const preferred = (await cookies()).get(ACTIVE_WORKSPACE_COOKIE)?.value;
  const active = list.find((m) => m.workspace.id === preferred) ?? list[0]!;
  if (!active.workspace.onboarding_completed_at) redirect("/onboarding");

  return { supabase, user, workspace: active.workspace, role: active.role, workspaces: list.map((m) => m.workspace) };
});

export async function getDashboardOverview(): Promise<DashboardOverview> {
  const { supabase, workspace } = await requireWorkspace();
  const { data, error } = await supabase.rpc("dashboard_overview", { p_workspace: workspace.id });
  if (error || !data) throw new Error(`dashboard_overview failed: ${error?.message ?? "no data"}`);
  return data as DashboardOverview;
}
