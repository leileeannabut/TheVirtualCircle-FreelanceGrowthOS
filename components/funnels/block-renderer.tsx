import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { Check, Download, Quote } from "lucide-react";
import type { Block } from "@/lib/funnels/blocks";
import { toSafeVideoEmbed } from "@/lib/video";
import { cn, formatMoney, storagePublicUrl } from "@/lib/utils";
import { BookCallButton } from "@/components/storefront/booking-widget";
import { FunnelForm } from "./funnel-form";

export interface RenderContext {
  mode: "live" | "preview";
  nextHref: string | null;
  stepId: string;
  variantId: string;
  storefrontSlug: string;
  funnelSlug: string;
  leadMagnetUrl?: string | null;
  packages: { id: string; name: string; description: string | null; price_cents: number; currency: string;
              billing: string; features: string[]; deposit_percent: number }[];
}

/** Renders a variant's blocks. Client-safe (no server imports) so the editor can use it for live preview. */
export function BlockRenderer({ blocks, ctx }: { blocks: Block[]; ctx: RenderContext }) {
  return (
    <div className="space-y-6">
      {blocks.map((b) => <BlockView key={b.id} block={b} ctx={ctx} />)}
    </div>
  );
}

function BlockView({ block: b, ctx }: { block: Block; ctx: RenderContext }) {
  const preview = ctx.mode === "preview";
  switch (b.type) {
    case "eyebrow":
      return <p className="text-sm font-semibold uppercase tracking-widest text-[var(--accent-text)]">{b.text}</p>;
    case "headline":
      return b.size === "xl"
        ? <h1 className="text-4xl font-bold leading-tight tracking-tight sm:text-5xl [font-family:var(--font-heading)]">{b.text}</h1>
        : <h2 className="text-3xl font-bold tracking-tight [font-family:var(--font-heading)]">{b.text}</h2>;
    case "text":
      return <p className="whitespace-pre-line text-lg leading-relaxed text-neutral-600">{b.text}</p>;
    case "bullets":
      return (
        <ul className="space-y-3">
          {b.items.map((it, i) => (
            <li key={i} className="flex gap-3 text-lg">
              <span className="mt-1 grid size-5 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)]">
                <Check className="size-3.5" aria-hidden />
              </span>
              {it}
            </li>
          ))}
        </ul>
      );
    case "image": {
      const src = storagePublicUrl(b.path);
      return src ? (
        <div className="relative aspect-video overflow-hidden rounded-2xl bg-neutral-100">
          <Image src={src} alt={b.alt} fill sizes="(min-width: 768px) 672px, 100vw" className="object-cover" />
        </div>
      ) : preview ? <Placeholder>Image — upload in the block settings</Placeholder> : null;
    }
    case "video": {
      const embed = toSafeVideoEmbed(b.url);
      return embed ? (
        <div className="aspect-video overflow-hidden rounded-2xl border border-neutral-200 shadow-lg">
          <iframe src={embed} title="Video" loading="lazy" className="size-full"
                  allow="encrypted-media; picture-in-picture; fullscreen" sandbox="allow-scripts allow-same-origin allow-presentation" />
        </div>
      ) : preview ? <Placeholder>Video — paste a YouTube, Vimeo or Loom link</Placeholder> : null;
    }
    case "testimonial":
      return (
        <figure className="rounded-2xl border border-neutral-200 bg-neutral-50 p-6">
          <Quote className="size-6 text-[var(--accent-text)]" aria-hidden />
          <blockquote className="mt-2 text-lg leading-relaxed">{b.quote}</blockquote>
          <figcaption className="mt-3 text-sm text-neutral-500">
            <span className="font-semibold text-neutral-800">{b.author}</span>{b.role && `, ${b.role}`}
          </figcaption>
        </figure>
      );
    case "form":
      return <FunnelForm block={b} ctx={ctx} />;
    case "cta":
      if (b.action === "booking") return preview ? <FakeButton>{b.label}</FakeButton> : <BookCallButton size="lg">{b.label}</BookCallButton>;
      if (preview || !ctx.nextHref) return <FakeButton>{b.label}</FakeButton>;
      return (
        <Link href={ctx.nextHref}
              className="inline-flex h-12 items-center justify-center rounded-full bg-[var(--accent)] px-8 font-medium text-[var(--accent-fg)] hover:opacity-90">
          {b.label}
        </Link>
      );
    case "booking":
      return preview ? <FakeButton>{b.label}</FakeButton> : <BookCallButton size="lg" className="w-full sm:w-auto">{b.label}</BookCallButton>;
    case "package_offer": {
      const p = ctx.packages.find((x) => x.id === b.packageId) ?? ctx.packages[0];
      if (!p) return preview ? <Placeholder>Package offer — add a service package to your storefront</Placeholder> : null;
      const deposit = Math.round((p.price_cents * p.deposit_percent) / 100);
      return (
        <div className="rounded-2xl border-2 border-[var(--accent)] p-6">
          <h3 className="text-xl font-semibold">{p.name}</h3>
          <p className="mt-2 text-3xl font-bold">{formatMoney(p.price_cents, p.currency)}
            <span className="text-base font-normal text-neutral-500">{p.billing === "monthly_retainer" ? "/month" : p.billing === "hourly" ? "/hour" : ""}</span>
          </p>
          {p.features.length > 0 && (
            <ul className="mt-4 space-y-1.5 text-sm">{p.features.map((f) => <li key={f} className="flex gap-2"><Check className="size-4 text-[var(--accent-text)]" aria-hidden />{f}</li>)}</ul>
          )}
          {/* Phase 3: Stripe Connect checkout for the deposit. Until then the offer routes to a call. */}
          <div className="mt-6">
            {preview ? <FakeButton>{b.label}</FakeButton> : <BookCallButton packageId={p.id} size="lg" className="w-full">{b.label}</BookCallButton>}
            {deposit > 0 && <p className="mt-2 text-center text-xs text-neutral-500">{formatMoney(deposit, p.currency)} deposit secures your start date</p>}
          </div>
        </div>
      );
    }
    case "lead_magnet_download":
      if (preview) return <FakeButton><Download className="size-4" /> {b.label}</FakeButton>;
      return ctx.leadMagnetUrl ? (
        <a href={ctx.leadMagnetUrl} target="_blank" rel="noopener"
           className="inline-flex h-12 items-center gap-2 rounded-full bg-[var(--accent)] px-8 font-medium text-[var(--accent-fg)] hover:opacity-90">
          <Download className="size-4" aria-hidden /> {b.label}
        </a>
      ) : <p className="text-sm text-neutral-500">Your download isn&apos;t ready yet. We have your details and will be in touch.</p>;
  }
}

function Placeholder({ children }: { children: ReactNode }) {
  return <div className="grid h-32 place-items-center rounded-2xl border-2 border-dashed border-neutral-300 text-sm text-neutral-500">{children}</div>;
}
function FakeButton({ children }: { children: ReactNode }) {
  return <span className={cn("inline-flex h-12 items-center gap-2 rounded-full bg-[var(--accent)] px-8 font-medium text-[var(--accent-fg)]")}>{children}</span>;
}
