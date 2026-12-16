import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/dashboard";
import { parseBlocksForRender } from "@/lib/funnels/blocks";
import { VariantEditor } from "@/components/funnels/variant-editor";

export const metadata: Metadata = { title: "Edit funnel page · The Virtual Circle" };

type Props = { params: Promise<{ id: string; stepId: string }> };

export default async function StepEditorPage({ params }: Props) {
  const { id, stepId } = await params;
  const { supabase } = await requireWorkspace();

  const { data: step } = await supabase.from("funnel_steps")
    .select("id, name, slug, kind, funnel:funnels(id, name, slug, storefront_id)").eq("id", stepId).eq("funnel_id", id).maybeSingle();
  if (!step) notFound();
  const funnel = (Array.isArray(step.funnel) ? step.funnel[0] : step.funnel) as { id: string; name: string; slug: string; storefront_id: string };

  const [{ data: variants }, { data: sf }, { data: packages }] = await Promise.all([
    supabase.from("funnel_step_variants").select("id, label, weight, is_active, content").eq("step_id", stepId).order("label"),
    supabase.from("storefronts").select("slug, accent_color, font_preset").eq("id", funnel.storefront_id).single(),
    supabase.from("service_packages").select("id, name, description, price_cents, currency, billing, features, deposit_percent")
      .eq("storefront_id", funnel.storefront_id).eq("is_active", true).order("position"),
  ]);
  if (!sf) notFound();

  return (
    <div className="space-y-4 p-6 lg:p-8">
      <div>
        <Link href={`/dashboard/funnels/${funnel.id}`} className="text-sm text-neutral-500 hover:underline">← {funnel.name}</Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{step.name} <span className="text-base font-normal text-neutral-500">/{step.slug}</span></h1>
      </div>
      <VariantEditor
        stepId={step.id}
        stepKind={step.kind as string}
        variants={(variants ?? []).map((v) => ({ id: v.id, label: v.label, weight: v.weight, isActive: v.is_active,
                                                 blocks: parseBlocksForRender(v.content) }))}
        theme={{ accent: sf.accent_color, font: sf.font_preset }}
        packages={(packages ?? []).map((p) => ({ ...p, features: p.features ?? [] }))}
        storefrontSlug={sf.slug}
        funnelSlug={funnel.slug}
      />
    </div>
  );
}
