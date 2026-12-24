import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowDown, ArrowRight, ExternalLink, FlaskConical, PencilLine, Split, Trophy } from "lucide-react";
import { requireWorkspace } from "@/lib/dashboard";
import { abVerdict, rate, stepConversion, type StepStats } from "@/lib/funnels/stats";
import { stepSettingsSchema } from "@/lib/funnels/blocks";
import { storefrontUrl } from "@/lib/hosts";
import { formatNumber } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FunnelChart } from "@/components/dashboard/funnel-chart";
import { StartAbTestButton } from "@/components/funnels/start-ab-test-button";
import { ActionForm } from "@/components/ui/action-form";
import { declareWinner, setFunnelStatus, setNurture } from "../actions";

export const metadata: Metadata = { title: "Funnel designer · The Virtual Circle" };

const KIND_LABEL: Record<string, string> = {
  landing: "Landing", optin: "Opt-in", lead_magnet: "Lead magnet", application: "Application",
  booking: "Booking", checkout: "Checkout", thank_you: "Thank you",
};

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> };
type Domain = { hostname: string; status: string };

export default async function FunnelDesignerPage({ params, searchParams }: Props) {
  const [{ id }, { error }] = await Promise.all([params, searchParams]);
  const { supabase, workspace } = await requireWorkspace();

  const { data: funnel } = await supabase.from("funnels")
    .select("id, name, slug, goal, status, nurture_campaign_id, storefront:storefronts(slug, custom_domains(hostname, status))")
    .eq("id", id).maybeSingle();
  if (!funnel) notFound();
  const { data: campaigns } = await supabase.from("campaigns").select("id, name, status").eq("workspace_id", workspace.id).neq("status", "archived").order("created_at");
  const { data: rawStats } = await supabase.rpc("funnel_stats", { p_funnel: id });
  const { data: stepRows } = await supabase.from("funnel_steps").select("id, settings").eq("funnel_id", id);

  const stats = (rawStats ?? []) as StepStats[];
  const settingsById = new Map((stepRows ?? []).map((r) => [r.id as string, stepSettingsSchema.catch({}).parse(r.settings)]));
  const branchOnly = new Set([...settingsById.values()].flatMap((s) => (s.qualify ? [s.qualify.onFail] : [])));
  const mainPath = stats.filter((s) => !branchOnly.has(s.slug));

  const sf = (Array.isArray(funnel.storefront) ? funnel.storefront[0] : funnel.storefront) as
    { slug: string; custom_domains: Domain | Domain[] | null } | null;
  // One-to-one embeds come back as an object, one-to-many as an array — accept both.
  const domains = sf?.custom_domains ? ([] as Domain[]).concat(sf.custom_domains) : [];
  const domain = domains.find((d) => d.status === "verified")?.hostname ?? null;
  const publicUrl = sf ? (domain ? `https://${domain}/f/${funnel.slug}` : `${storefrontUrl(sf.slug)}/f/${funnel.slug}`) : null;

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6 lg:p-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/dashboard/funnels" className="text-sm text-neutral-500 hover:underline">← Funnels</Link>
          <h1 className="mt-1 flex items-center gap-3 text-2xl font-semibold tracking-tight">
            {funnel.name}
            <Badge tone={funnel.status === "published" ? "green" : "neutral"}>{funnel.status}</Badge>
          </h1>
          {publicUrl && (
            <a href={publicUrl} target="_blank" className="mt-1 inline-flex items-center gap-1 text-sm text-brand-700 hover:underline">
              {publicUrl.replace(/^https?:\/\//, "")} <ExternalLink className="size-3.5" aria-hidden />
            </a>
          )}
        </div>
        <form action={setFunnelStatus.bind(null, funnel.id, funnel.status === "published" ? "draft" : "published")}>
          <Button type="submit" variant={funnel.status === "published" ? "outline" : "default"}>
            {funnel.status === "published" ? "Unpublish" : "Publish funnel"}
          </Button>
        </form>
      </header>

      {error && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{error}{" "}
        <Link href="/dashboard/billing" className="font-medium underline">Compare plans</Link></div>}

      {/* ── Flow canvas ─────────────────────────────────────────────────────── */}
      <Card>
        <CardHeader><CardTitle>Flow</CardTitle></CardHeader>
        <CardContent>
          <ol className="flex flex-col gap-3 overflow-x-auto pb-2 lg:flex-row lg:items-stretch">
            {mainPath.map((s, i) => {
              const settings = settingsById.get(s.step_id) ?? {};
              const conv = stepConversion(s, mainPath[i + 1]);
              const verdict = abVerdict(s.variants);
              const branch = settings.qualify ? stats.find((x) => x.slug === settings.qualify!.onFail) : undefined;
              return (
                <li key={s.step_id} className="flex flex-col items-center gap-3 lg:flex-row">
                  <div className="flex flex-col gap-2">
                    <article className="w-64 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
                      <div className="flex items-center justify-between">
                        <Badge tone="violet">{KIND_LABEL[s.kind]}</Badge>
                        <span className="text-xs text-neutral-500">/{s.slug}</span>
                      </div>
                      <h3 className="mt-2 font-semibold">{s.name}</h3>
                      <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                        <div><dt className="text-neutral-500">Visitors</dt><dd className="text-base font-semibold tabular-nums">{formatNumber(s.visitors)}</dd></div>
                        <div><dt className="text-neutral-500">Converts</dt><dd className="text-base font-semibold tabular-nums">{conv == null ? "—" : `${Math.round(conv * 100)}%`}</dd></div>
                      </dl>

                      {s.variants.length > 1 && (
                        <div className="mt-3 space-y-1 rounded-lg bg-neutral-50 p-2 text-xs">
                          <div className="flex items-center gap-1 font-medium text-neutral-700"><FlaskConical className="size-3.5" aria-hidden /> A/B test</div>
                          {s.variants.map((v) => (
                            <div key={v.variant_id} className="flex items-center justify-between">
                              <span className={v.is_active ? "" : "text-neutral-500 line-through"}>
                                {v.label} · {v.weight}%
                              </span>
                              <span className="tabular-nums">{formatNumber(v.visitors)} → {Math.round(rate(v) * 100)}%</span>
                            </div>
                          ))}
                          {verdict && (
                            <p className="pt-1 text-neutral-500">
                              {verdict.status === "collecting" && "Collecting data (50+ visitors per variant needed)."}
                              {verdict.status === "no_difference_yet" && "No significant difference yet."}
                              {verdict.status === "winner" && (
                                <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                                  <Trophy className="size-3.5" aria-hidden /> {verdict.leader.label} wins (95% confidence)
                                </span>
                              )}
                            </p>
                          )}
                          {verdict?.status === "winner" && (
                            <form action={declareWinner.bind(null, s.step_id, verdict.leader.variant_id, funnel.id)}>
                              <button className="mt-1 text-brand-700 hover:underline">Send 100% to {verdict.leader.label}</button>
                            </form>
                          )}
                        </div>
                      )}

                      <div className="mt-4 flex items-center justify-between">
                        <Link href={`/dashboard/funnels/${funnel.id}/steps/${s.step_id}`}
                              className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline">
                          <PencilLine className="size-3.5" aria-hidden /> Edit page
                        </Link>
                        {s.variants.length === 1 && <StartAbTestButton stepId={s.step_id} funnelId={funnel.id} />}
                      </div>
                    </article>

                    {branch && (
                      <div className="flex flex-col items-center gap-1">
                        <span className="inline-flex items-center gap-1 text-xs text-neutral-500"><Split className="size-3.5" aria-hidden /> Not qualified</span>
                        <ArrowDown className="size-4 text-neutral-300" aria-hidden />
                        <article className="w-64 rounded-xl border border-dashed border-neutral-300 bg-neutral-50 p-4">
                          <Badge tone="amber">{KIND_LABEL[branch.kind]}</Badge>
                          <h3 className="mt-2 font-semibold">{branch.name}</h3>
                          <p className="mt-1 text-xs text-neutral-500">{formatNumber(branch.visitors)} visitors</p>
                          <Link href={`/dashboard/funnels/${funnel.id}/steps/${branch.step_id}`}
                                className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline">
                            <PencilLine className="size-3.5" aria-hidden /> Edit page
                          </Link>
                        </article>
                      </div>
                    )}
                  </div>
                  {i < mainPath.length - 1 && (
                    <ArrowRight className="hidden size-5 shrink-0 text-neutral-300 lg:block" aria-hidden />
                  )}
                </li>
              );
            })}
          </ol>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Unique visitors by step · last 30 days</CardTitle></CardHeader>
          <CardContent><FunnelChart steps={mainPath} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Follow-up</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-neutral-600">Everyone who fills in a form appears in <Link href="/dashboard/leads" className="underline">Leads</Link>, with their answers.</p>
            <ActionForm action={setNurture.bind(null, funnel.id)} submit="Save" size="sm" variant="outline" className="space-y-2">
              <label className="block space-y-1"><span className="font-medium">Send these people a campaign</span>
                <select name="campaign" defaultValue={funnel.nurture_campaign_id ?? ""} className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2">
                  <option value="">No follow-up emails</option>
                  {campaigns?.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.status === "active" ? "running" : c.status})</option>)}
                </select></label>
              <p className="text-xs text-neutral-500">People are added while the campaign is running. <Link href="/dashboard/outreach" className="underline">Campaigns</Link></p>
            </ActionForm>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
