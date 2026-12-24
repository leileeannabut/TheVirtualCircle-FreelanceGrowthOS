import { redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/dashboard";
import { PLANS } from "@/lib/plans";
import { storefrontUrl } from "@/lib/hosts";
import { storagePublicUrl } from "@/lib/utils";
import type { EditorValues } from "@/lib/storefront-editor";
import { StorefrontEditor } from "@/components/storefront-editor/editor";

export const metadata = { title: "Storefront" };

const LIVE = ["active", "trialing", "past_due"];
const hhmm = (t: string) => t.slice(0, 5);

export default async function StorefrontPage({ searchParams }: { searchParams: Promise<{ id?: string; welcome?: string }> }) {
  const sp = await searchParams;
  const { supabase, workspace } = await requireWorkspace();

  const { data: list } = await supabase.from("storefronts").select("id, slug, display_name")
    .eq("workspace_id", workspace.id).order("created_at");
  if (!list?.length) redirect("/onboarding");
  const current = list.find((s) => s.id === sp.id) ?? list[0]!;

  const [{ data: sf }, { data: pkgs }, { data: st }, { data: rules }, { data: catalog }, { data: ws }, { data: domain }] = await Promise.all([
    supabase.from("storefronts").select("*").eq("id", current.id).single(),
    supabase.from("service_packages").select("*").eq("storefront_id", current.id).eq("is_active", true).order("position"),
    supabase.from("storefront_tools").select("position, tool:tools(slug)").eq("storefront_id", current.id).order("position"),
    supabase.from("availability_rules").select("weekday, start_time, end_time").eq("storefront_id", current.id).order("weekday").order("start_time"),
    supabase.from("tools").select("slug, name, category").order("category").order("name"),
    supabase.from("workspaces").select("subscription_status").eq("id", workspace.id).single(),
    supabase.from("custom_domains").select("hostname, verified_at").eq("storefront_id", current.id).not("verified_at", "is", null).maybeSingle(),
  ]);
  if (!sf) redirect("/dashboard");

  const initial: EditorValues = {
    slug: sf.slug, display_name: sf.display_name, headline: sf.headline,
    value_proposition: sf.value_proposition ?? "", bio: sf.bio ?? "", location: sf.location ?? "",
    timezone: sf.timezone, video_url: sf.video_url ?? "", headshot_path: sf.headshot_path ?? "",
    accent_color: sf.accent_color, font_preset: sf.font_preset,
    seo_title: sf.seo_title ?? "", seo_description: sf.seo_description ?? "",
    booking_enabled: sf.booking_enabled, booking_duration_min: sf.booking_duration_min, booking_buffer_min: sf.booking_buffer_min,
    booking_notice_hours: sf.booking_notice_hours, booking_horizon_days: sf.booking_horizon_days,
    is_published: sf.is_published,
    packages: (pkgs ?? []).map((p) => ({
      id: p.id, name: p.name, description: p.description ?? "", billing: p.billing,
      hours_per_month: p.hours_per_month == null ? null : Number(p.hours_per_month),
      price_cents: p.price_cents, features: p.features ?? [], deposit_percent: p.deposit_percent, is_featured: p.is_featured,
    })),
    tools: (st ?? []).map((r) => {
      const t = Array.isArray(r.tool) ? r.tool[0] : r.tool;
      return (t as { slug: string } | null)?.slug;
    }).filter((s): s is string => !!s),
    availability: (rules ?? []).map((r) => ({ weekday: r.weekday, start: hhmm(r.start_time), end: hhmm(r.end_time) })),
  };

  const plan = PLANS[workspace.plan_tier];
  return (
    <StorefrontEditor
      key={sf.id}
      storefrontId={sf.id}
      initial={initial}
      storefronts={list.length > 1 ? list : []}
      tools={catalog ?? []}
      subscriptionLive={!!ws && LIVE.includes(ws.subscription_status)}
      liveUrl={storefrontUrl(sf.slug, domain?.hostname)}
      rootUrl={storefrontUrl("").replace(/\/$/, "")}
      headshotBase={storagePublicUrl("x")!.slice(0, -1)}
      welcome={!!sp.welcome}
      showBadge={!plan.removePoweredBy}
      canAdd={list.length < plan.storefrontsLimit}
    />
  );
}
