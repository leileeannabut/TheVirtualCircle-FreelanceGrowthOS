"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown, ArrowUp, Check, ExternalLink, Globe, ImageUp, Loader2, Plus, Sparkles, Star, Trash2, X,
} from "lucide-react";
import { addStorefront, checkSlug, saveStorefront, uploadHeadshot } from "@/app/dashboard/storefront/actions";
import {
  ACCENTS, FONT_PRESETS, SLUG_RE, WEEKDAYS, editorSchema, type EditorPackage, type EditorValues,
} from "@/lib/storefront-editor";
import { Button } from "@/components/ui/button";
import { cn, readableForeground } from "@/lib/utils";

type Tool = { slug: string; name: string; category: string };
type Props = {
  storefrontId: string;
  initial: EditorValues;
  storefronts: { id: string; slug: string; display_name: string }[];
  tools: Tool[];
  subscriptionLive: boolean;
  liveUrl: string;
  rootUrl: string;
  headshotBase: string;
  welcome: boolean;
  showBadge: boolean;
  canAdd: boolean;
};

const BILLING_LABEL = { monthly_retainer: "per month", hourly: "per hour", one_time: "one-time" } as const;

export function StorefrontEditor(p: Props) {
  const router = useRouter();
  const [v, setV] = useState<EditorValues>(p.initial);
  const [saved, setSaved] = useState<EditorValues>(p.initial);
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saving, startSave] = useTransition();
  const dirty = useMemo(() => JSON.stringify(v) !== JSON.stringify(saved), [v, saved]);

  const set = <K extends keyof EditorValues>(k: K, val: EditorValues[K]) => setV((x) => ({ ...x, [k]: val }));

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  function save(next: EditorValues = v) {
    const local = editorSchema.safeParse(next);
    if (!local.success) {
      const i = local.error.issues[0]!;
      setError({ message: i.message, field: i.path.join(".") });
      return;
    }
    startSave(async () => {
      const res = await saveStorefront(p.storefrontId, next);
      if (!res.ok) { setError({ message: res.error, field: res.field }); return; }
      setError(null);
      const committed = { ...next, slug: res.slug };
      setV(committed); setSaved(committed); setSavedAt(res.savedAt);
      router.refresh();   // picks up new package ids and the new live URL
    });
  }

  const published = saved.is_published;
  const status = !published ? { label: "Draft", cls: "bg-neutral-100 text-neutral-700" }
    : p.subscriptionLive ? { label: "Live", cls: "bg-emerald-100 text-emerald-800" }
    : { label: "Waiting for plan", cls: "bg-amber-100 text-amber-800" };

  return (
    <div className="pb-24">
      {/* Sticky action bar */}
      <div className="sticky top-0 z-20 border-b border-neutral-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-6 py-3">
          <h1 className="text-lg font-semibold">Storefront</h1>
          <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", status.cls)}>{status.label}</span>
          {p.storefronts.length > 0 && (
            <select aria-label="Storefront" className="rounded-lg border border-neutral-300 px-2 py-1 text-sm"
                    value={p.storefrontId} onChange={(e) => router.push(`/dashboard/storefront?id=${e.target.value}`)}>
              {p.storefronts.map((s) => <option key={s.id} value={s.id}>{s.display_name} ({s.slug})</option>)}
            </select>
          )}
          {p.canAdd && (
            <button type="button" className="rounded-lg border border-neutral-300 px-2 py-1 text-sm hover:bg-neutral-50" disabled={dirty}
                    title={dirty ? "Save your changes first" : undefined}
                    onClick={async () => { const r = await addStorefront(); if (r?.error) window.alert(r.error); }}>Add a storefront</button>
          )}
          <div className="ml-auto flex items-center gap-2">
            <span className="text-xs text-neutral-500" aria-live="polite">
              {saving ? "Saving…" : dirty ? "Unsaved changes" : savedAt ? "All changes saved" : ""}
            </span>
            {published && p.subscriptionLive && (
              <a href={p.liveUrl} target="_blank" rel="noopener"
                 className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm text-neutral-700 hover:bg-neutral-100">
                <ExternalLink className="size-4" /> View live
              </a>
            )}
            <Button size="sm" onClick={() => save()} disabled={!dirty || saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Save
            </Button>
          </div>
        </div>
        {error && (
          <div role="alert" className="mx-auto flex max-w-5xl items-center gap-2 px-6 pb-3 text-sm text-red-700">
            <X className="size-4" /> {error.message}
          </div>
        )}
      </div>

      <div className="mx-auto max-w-5xl space-y-6 px-6 py-8">
        {p.welcome && (
          <div className="flex items-start gap-3 rounded-2xl bg-brand-50 p-5 text-sm text-navy-900">
            <Sparkles className="mt-0.5 size-5 shrink-0 text-brand-700" aria-hidden />
            <div>
              <p className="font-medium">Your first draft is ready.</p>
              <p className="mt-1 text-navy-900/80">
                We wrote your headline, bio and three packages from your answers. Check the prices, add a photo, then switch on
                {" "}<strong>Published</strong> below to go live. It&apos;s free.
              </p>
            </div>
          </div>
        )}

        <PublishCard v={v} published={published} subscriptionLive={p.subscriptionLive} saving={saving}
                     onToggle={(on) => { const next = { ...v, is_published: on }; setV(next); save(next); }} />

        <Card title="Profile" description="The first thing prospects see.">
          <div className="grid gap-5 md:grid-cols-[160px_1fr]">
            <Headshot storefrontId={p.storefrontId} path={v.headshot_path} base={p.headshotBase} name={v.display_name}
                      accent={v.accent_color} onChange={(path) => set("headshot_path", path)} />
            <div className="grid gap-4">
              <Field label="Name" error={error?.field === "display_name"}>
                <input className={input} value={v.display_name} maxLength={80} onChange={(e) => set("display_name", e.target.value)} />
              </Field>
              <Field label="Headline" hint={`${v.headline.length}/90`} error={error?.field === "headline"}>
                <input className={input} value={v.headline} maxLength={90} onChange={(e) => set("headline", e.target.value)} />
              </Field>
              <Field label="Value proposition" hint="One sentence on the outcome you deliver.">
                <textarea className={input} rows={2} maxLength={240} value={v.value_proposition}
                          onChange={(e) => set("value_proposition", e.target.value)} />
              </Field>
            </div>
          </div>
          <Field label="About you" hint={`${v.bio.length}/1500`}>
            <textarea className={input} rows={6} maxLength={1500} value={v.bio} onChange={(e) => set("bio", e.target.value)} />
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Location" hint="Optional">
              <input className={input} value={v.location} maxLength={80} onChange={(e) => set("location", e.target.value)} />
            </Field>
            <Field label="Intro video" hint="YouTube, Vimeo or Loom link" error={error?.field === "video_url"}>
              <input className={input} type="url" placeholder="https://www.loom.com/share/…" value={v.video_url}
                     onChange={(e) => set("video_url", e.target.value.trim())} />
            </Field>
          </div>
        </Card>

        <SlugCard storefrontId={p.storefrontId} value={v.slug} saved={saved.slug} rootUrl={p.rootUrl}
                  error={error?.field === "slug"} onChange={(s) => set("slug", s)} />

        <Card title="Brand" description="Your colour and type. The platform stays out of the way.">
          <div className="grid gap-6 md:grid-cols-[1fr_320px]">
            <div className="space-y-5">
              <div>
                <div className="mb-2 text-sm font-medium">Accent colour</div>
                <div className="flex flex-wrap items-center gap-2">
                  {ACCENTS.map((c) => (
                    <button key={c} type="button" aria-label={`Accent ${c}`} aria-pressed={v.accent_color.toLowerCase() === c.toLowerCase()}
                            onClick={() => set("accent_color", c)} style={{ background: c }}
                            className="grid size-9 place-items-center rounded-full ring-offset-2 aria-pressed:ring-2 aria-pressed:ring-neutral-900">
                      {v.accent_color.toLowerCase() === c.toLowerCase() && <Check className="size-4" style={{ color: readableForeground(c) }} />}
                    </button>
                  ))}
                  <label className="ml-2 flex items-center gap-2 rounded-lg border border-neutral-300 px-2 py-1 text-sm">
                    <input type="color" value={v.accent_color} onChange={(e) => set("accent_color", e.target.value.toUpperCase())}
                           className="size-6 cursor-pointer border-0 bg-transparent p-0" aria-label="Custom accent colour" />
                    <span className="font-mono text-xs">{v.accent_color.toUpperCase()}</span>
                  </label>
                </div>
              </div>
              <div>
                <div className="mb-2 text-sm font-medium">Typography</div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {FONT_PRESETS.map((f) => (
                    <button key={f.value} type="button" aria-pressed={v.font_preset === f.value} onClick={() => set("font_preset", f.value)}
                            className={cn("rounded-xl border p-3 text-left", v.font_preset === f.value ? "border-neutral-900 ring-1 ring-neutral-900" : "border-neutral-200")}>
                      <span className={cn("block text-2xl", f.sample)}>Aa</span>
                      <span className="text-xs text-neutral-500">{f.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <MiniPreview v={v} base={p.headshotBase} showBadge={p.showBadge} />
          </div>
        </Card>

        <PackagesCard packages={v.packages} onChange={(pk) => set("packages", pk)} errorField={error?.field} />

        <ToolsCard catalog={p.tools} selected={v.tools} onChange={(t) => set("tools", t)} />

        <BookingCard v={v} set={set} />

        <Card title="Search & sharing" description="How your page appears on Google and in link previews.">
          <Field label="Page title" hint={`${(v.seo_title || v.display_name).length}/70 · defaults to your name and headline`}>
            <input className={input} maxLength={70} placeholder={`${v.display_name} · ${v.headline}`} value={v.seo_title}
                   onChange={(e) => set("seo_title", e.target.value)} />
          </Field>
          <Field label="Description" hint={`${v.seo_description.length}/160`}>
            <textarea className={input} rows={2} maxLength={160} value={v.seo_description} onChange={(e) => set("seo_description", e.target.value)} />
          </Field>
        </Card>
      </div>
    </div>
  );
}

// ───────────────────────────────────────────── pieces

const input = "w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none";

function Card({ title, description, children, action }: { title: string; description?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="rounded-2xl border border-neutral-200 bg-white p-6">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold">{title}</h2>
          {description && <p className="text-sm text-neutral-500">{description}</p>}
        </div>
        {action}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: boolean; children: ReactNode }) {
  return (
    <label className={cn("block text-sm", error && "[&_input]:border-red-500 [&_textarea]:border-red-500")}>
      <span className="mb-1 flex justify-between gap-2"><span className="font-medium">{label}</span>
        {hint && <span className="text-xs text-neutral-500">{hint}</span>}</span>
      {children}
    </label>
  );
}

function PublishCard({ v, published, subscriptionLive, saving, onToggle }: {
  v: EditorValues; published: boolean; subscriptionLive: boolean; saving: boolean; onToggle: (on: boolean) => void;
}) {
  const missing = [
    !v.headshot_path && "a photo",
    v.packages.length === 0 && "at least one package",
    v.bio.trim().length < 80 && "a short bio",
  ].filter(Boolean) as string[];
  return (
    <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-neutral-200 bg-white p-6">
      <div className="flex items-start gap-3">
        <Globe className="mt-0.5 size-5 text-neutral-500" aria-hidden />
        <div className="text-sm">
          <p className="font-medium">{published ? "Your storefront is published" : "Your storefront is a draft"}</p>
          <p className="text-neutral-500">
            {published && !subscriptionLive ? <>It will be visible as soon as your plan is active. <Link className="underline" href="/dashboard/billing">Choose a plan</Link>.</>
              : published ? "Anyone with your link can view it and book a call."
              : missing.length ? `Before publishing, consider adding ${missing.join(", ")}.` : "Everything looks ready."}
          </p>
        </div>
      </div>
      <button type="button" role="switch" aria-checked={published} disabled={saving} onClick={() => onToggle(!published)}
              className={cn("relative h-7 w-12 rounded-full transition", published ? "bg-emerald-600" : "bg-neutral-300")}>
        <span className="sr-only">Published</span>
        <span className={cn("absolute top-1 size-5 rounded-full bg-white shadow transition-all", published ? "left-6" : "left-1")} />
      </button>
    </section>
  );
}

function Headshot({ storefrontId, path, base, name, accent, onChange }: {
  storefrontId: string; path: string; base: string; name: string; accent: string; onChange: (p: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const initials = name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="grid size-32 place-items-center overflow-hidden rounded-full text-3xl font-semibold"
           style={{ background: accent, color: readableForeground(accent) }}>
        {path ? <img src={base + path} alt="" className="size-full object-cover" /> : initials}
      </div>
      <input ref={ref} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
             onChange={(e) => {
               const f = e.target.files?.[0]; if (!f) return;
               const fd = new FormData(); fd.set("file", f);
               start(async () => {
                 const r = await uploadHeadshot(storefrontId, fd);
                 if (r.ok) { setErr(null); onChange(r.path); } else setErr(r.error);
               });
               e.target.value = "";
             }} />
      <div className="flex gap-1">
        <Button type="button" size="sm" variant="outline" onClick={() => ref.current?.click()} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <ImageUp className="size-4" />} {path ? "Change" : "Upload"}
        </Button>
        {path && <Button type="button" size="sm" variant="ghost" aria-label="Remove photo" onClick={() => onChange("")}><Trash2 className="size-4" /></Button>}
      </div>
      {err && <p className="text-center text-xs text-red-600">{err}</p>}
    </div>
  );
}

function SlugCard({ storefrontId, value, saved, rootUrl, error, onChange }: {
  storefrontId: string; value: string; saved: string; rootUrl: string; error: boolean; onChange: (s: string) => void;
}) {
  const [state, setState] = useState<"idle" | "checking" | "ok" | "taken" | "invalid">("idle");
  useEffect(() => {
    if (value === saved) { setState("idle"); return; }
    if (!SLUG_RE.test(value)) { setState("invalid"); return; }
    setState("checking");
    const t = setTimeout(async () => setState((await checkSlug(storefrontId, value)) ? "ok" : "taken"), 400);
    return () => clearTimeout(t);
  }, [value, saved, storefrontId]);
  const host = rootUrl.replace(/^https?:\/\//, "");
  return (
    <Card title="Your link" description="Share this anywhere: email signature, LinkedIn, proposals.">
      <div className={cn("flex items-center overflow-hidden rounded-lg border text-sm focus-within:border-brand-600",
                         error || state === "taken" || state === "invalid" ? "border-red-500" : "border-neutral-300")}>
        <span className="border-r border-neutral-200 bg-neutral-50 px-3 py-2 text-neutral-500">{host}/</span>
        <input aria-label="Storefront link" className="min-w-0 flex-1 px-3 py-2 focus:outline-none" value={value} maxLength={40}
               onChange={(e) => onChange(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))} />
        <span className="px-3 text-xs" aria-live="polite">
          {state === "checking" && <Loader2 className="size-4 animate-spin text-neutral-500" />}
          {state === "ok" && <span className="text-emerald-700">Available</span>}
          {state === "taken" && <span className="text-red-600">Taken</span>}
          {state === "invalid" && <span className="text-red-600">3–40 letters, numbers, dashes</span>}
        </span>
      </div>
      {value !== saved && <p className="text-xs text-amber-700">Changing your link breaks links you've already shared to {host}/{saved}.</p>}
      <p className="text-xs text-neutral-500">Want your own domain? It is part of the Growth and Agency plans; see Settings.</p>
    </Card>
  );
}

function MiniPreview({ v, base, showBadge }: { v: EditorValues; base: string; showBadge: boolean }) {
  const font = FONT_PRESETS.find((f) => f.value === v.font_preset)!.sample;
  const featured = v.packages.find((x) => x.is_featured) ?? v.packages[0];
  return (
    <div aria-label="Preview" className="overflow-hidden rounded-xl border border-neutral-200 bg-white text-left shadow-sm">
      <div className="space-y-2 p-5" style={{ background: `linear-gradient(180deg, ${v.accent_color}14, transparent)` }}>
        <div className="flex items-center gap-2">
          <div className="size-8 overflow-hidden rounded-full" style={{ background: v.accent_color }}>
            {v.headshot_path && <img src={base + v.headshot_path} alt="" className="size-full object-cover" />}
          </div>
          <span className="text-xs font-medium">{v.display_name}</span>
        </div>
        <p className={cn("text-lg leading-tight font-semibold", font)}>{v.headline || "Your headline"}</p>
        <span className="inline-block rounded-md px-3 py-1.5 text-xs font-medium"
              style={{ background: v.accent_color, color: readableForeground(v.accent_color) }}>Book a discovery call</span>
      </div>
      {featured && (
        <div className="m-4 mt-0 rounded-lg border p-3 text-xs" style={{ borderColor: v.accent_color }}>
          <div className="font-medium">{featured.name}</div>
          <div className="text-neutral-500">${(featured.price_cents / 100).toLocaleString()} {BILLING_LABEL[featured.billing]}</div>
        </div>
      )}
      {showBadge && <p className="border-t border-neutral-100 py-1.5 text-center text-[10px] text-neutral-500">Powered by The Virtual Circle</p>}
    </div>
  );
}

function PackagesCard({ packages, onChange, errorField }: { packages: EditorPackage[]; onChange: (p: EditorPackage[]) => void; errorField?: string }) {
  const update = (i: number, patch: Partial<EditorPackage>) => onChange(packages.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...packages]; const [x] = next.splice(i, 1); next.splice(i + d, 0, x!); onChange(next);
  };
  const add = () => onChange([...packages, {
    id: null, name: "New package", description: "", billing: "monthly_retainer", hours_per_month: 10,
    price_cents: packages.at(-1)?.price_cents ?? 50000, features: [], deposit_percent: 50, is_featured: false,
  }]);
  return (
    <Card title="Packages" description="Clear, fixed-scope offers convert better than an hourly rate alone."
          action={packages.length < 6 && <Button size="sm" variant="outline" onClick={add}><Plus className="size-4" /> Add package</Button>}>
      {packages.length === 0 && <p className="rounded-lg bg-neutral-50 p-4 text-sm text-neutral-500">No packages yet.</p>}
      {packages.map((pk, i) => (
        <div key={pk.id ?? `new-${i}`} className={cn("rounded-xl border p-4", errorField?.startsWith(`packages.${i}`) ? "border-red-400" : "border-neutral-200")}>
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label="Package name" className={cn(input, "flex-1 font-medium")} value={pk.name} maxLength={80}
                   onChange={(e) => update(i, { name: e.target.value })} />
            <button type="button" onClick={() => onChange(packages.map((p, j) => ({ ...p, is_featured: j === i ? !p.is_featured : false })))}
                    aria-pressed={pk.is_featured} title="Highlight this package"
                    className={cn("rounded-lg border px-2.5 py-2 text-xs", pk.is_featured ? "border-amber-400 bg-amber-50 text-amber-800" : "border-neutral-200 text-neutral-500")}>
              <Star className={cn("inline size-3.5", pk.is_featured && "fill-amber-400")} /> {pk.is_featured ? "Highlighted" : "Highlight"}
            </button>
            <Button size="sm" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="size-4" /></Button>
            <Button size="sm" variant="ghost" aria-label="Move down" disabled={i === packages.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-4" /></Button>
            <Button size="sm" variant="ghost" aria-label="Delete package" onClick={() => onChange(packages.filter((_, j) => j !== i))}><Trash2 className="size-4" /></Button>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-4">
            <Field label="Price (USD)">
              <input className={input} type="number" min={0} step={1} value={pk.price_cents / 100}
                     onChange={(e) => update(i, { price_cents: Math.round(Number(e.target.value) * 100) })} />
            </Field>
            <Field label="Billing">
              <select className={input} value={pk.billing} onChange={(e) => update(i, { billing: e.target.value as EditorPackage["billing"] })}>
                <option value="monthly_retainer">Monthly retainer</option><option value="hourly">Hourly</option><option value="one_time">One-time project</option>
              </select>
            </Field>
            <Field label="Hours / month">
              <input className={input} type="number" min={1} disabled={pk.billing !== "monthly_retainer"} value={pk.hours_per_month ?? ""}
                     onChange={(e) => update(i, { hours_per_month: e.target.value ? Number(e.target.value) : null })} />
            </Field>
            <Field label="Deposit %">
              <input className={input} type="number" min={0} max={100} value={pk.deposit_percent}
                     onChange={(e) => update(i, { deposit_percent: Number(e.target.value) })} />
            </Field>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Description">
              <textarea className={input} rows={3} maxLength={400} value={pk.description} onChange={(e) => update(i, { description: e.target.value })} />
            </Field>
            <Field label="What's included" hint="One per line">
              <textarea className={input} rows={3} value={pk.features.join("\n")}
                        onChange={(e) => update(i, { features: e.target.value.split("\n").map((s) => s.slice(0, 120)).slice(0, 10) })}
                        onBlur={() => update(i, { features: pk.features.map((s) => s.trim()).filter(Boolean) })} />
            </Field>
          </div>
        </div>
      ))}
    </Card>
  );
}

function ToolsCard({ catalog, selected, onChange }: { catalog: Tool[]; selected: string[]; onChange: (t: string[]) => void }) {
  const [q, setQ] = useState("");
  const groups = useMemo(() => {
    const m = new Map<string, Tool[]>();
    for (const t of catalog.filter((t) => t.name.toLowerCase().includes(q.toLowerCase()))) m.set(t.category, [...(m.get(t.category) ?? []), t]);
    return [...m.entries()];
  }, [catalog, q]);
  return (
    <Card title="Tools" description={`${selected.length} selected · shown in the order you pick them.`}
          action={<input className={cn(input, "w-44")} placeholder="Search tools" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tools" />}>
      {groups.map(([cat, list]) => (
        <div key={cat}>
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-neutral-500">{cat}</div>
          <div className="flex flex-wrap gap-2">
            {list.map((t) => {
              const on = selected.includes(t.slug);
              return (
                <button key={t.slug} type="button" aria-pressed={on} disabled={!on && selected.length >= 30}
                        onClick={() => onChange(on ? selected.filter((s) => s !== t.slug) : [...selected, t.slug])}
                        className={cn("rounded-full border px-3 py-1 text-sm", on ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-300 hover:border-neutral-500")}>
                  {t.name}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </Card>
  );
}

function BookingCard({ v, set }: { v: EditorValues; set: <K extends keyof EditorValues>(k: K, val: EditorValues[K]) => void }) {
  const zones = useMemo(() => (typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [v.timezone]), [v.timezone]);
  const byDay = (d: number) => v.availability.map((r, idx) => ({ ...r, idx })).filter((r) => r.weekday === d);
  const setRule = (idx: number, patch: Partial<EditorValues["availability"][number]>) =>
    set("availability", v.availability.map((r, j) => (j === idx ? { ...r, ...patch } : r)));
  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <Card title="Discovery calls" description="Prospects book straight into these hours. Double-booking is impossible."
          action={
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={v.booking_enabled} onChange={(e) => set("booking_enabled", e.target.checked)} className="size-4 accent-navy-900" />
              Accept bookings
            </label>
          }>
      <fieldset disabled={!v.booking_enabled} className="min-w-0 space-y-5 disabled:opacity-50">
        <div className="grid gap-3 sm:grid-cols-5">
          <Field label="Call length">
            <select className={input} value={v.booking_duration_min} onChange={(e) => set("booking_duration_min", Number(e.target.value))}>
              {[15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>{m} min</option>)}
            </select>
          </Field>
          <Field label="Buffer">
            <select className={input} value={v.booking_buffer_min} onChange={(e) => set("booking_buffer_min", Number(e.target.value))}>
              {[0, 5, 10, 15, 30].map((m) => <option key={m} value={m}>{m} min</option>)}
            </select>
          </Field>
          <Field label="Min. notice">
            <select className={input} value={v.booking_notice_hours} onChange={(e) => set("booking_notice_hours", Number(e.target.value))}>
              {[0, 2, 4, 12, 24, 48].map((h) => <option key={h} value={h}>{h ? `${h} h` : "None"}</option>)}
            </select>
          </Field>
          <Field label="Book ahead">
            <select className={input} value={v.booking_horizon_days} onChange={(e) => set("booking_horizon_days", Number(e.target.value))}>
              {[7, 14, 21, 30, 60].map((d) => <option key={d} value={d}>{d} days</option>)}
            </select>
          </Field>
          <Field label="Timezone">
            <select className={input} value={v.timezone} onChange={(e) => set("timezone", e.target.value)}>
              {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
            </select>
          </Field>
        </div>
        <div className="divide-y divide-neutral-100 rounded-xl border border-neutral-200">
          {order.map((d) => {
            const rules = byDay(d);
            return (
              <div key={d} className="flex flex-wrap items-center gap-3 px-3 py-2.5 sm:px-4 text-sm">
                <label className="flex w-20 items-center gap-2 font-medium">
                  <input type="checkbox" className="size-4 accent-navy-900" checked={rules.length > 0}
                         onChange={(e) => set("availability", e.target.checked
                           ? [...v.availability, { weekday: d, start: "09:00", end: "17:00" }]
                           : v.availability.filter((r) => r.weekday !== d))} />
                  {WEEKDAYS[d]}
                </label>
                {rules.length === 0 && <span className="text-neutral-500">Unavailable</span>}
                {rules.map((r) => (
                  <span key={r.idx} className="flex min-w-0 max-w-full items-center gap-1">
                    <input type="time" aria-label={`${WEEKDAYS[d]} start`} className={cn(input, "w-32 min-w-0 px-2 py-1 sm:px-3 max-sm:[&::-webkit-calendar-picker-indicator]:hidden")} value={r.start} onChange={(e) => setRule(r.idx, { start: e.target.value })} />
                    <span className="text-neutral-500">–</span>
                    <input type="time" aria-label={`${WEEKDAYS[d]} end`} className={cn(input, "w-32 min-w-0 px-2 py-1 sm:px-3 max-sm:[&::-webkit-calendar-picker-indicator]:hidden", r.end <= r.start && "border-red-500")} value={r.end} onChange={(e) => setRule(r.idx, { end: e.target.value })} />
                    <Button size="sm" variant="ghost" aria-label="Remove hours" onClick={() => set("availability", v.availability.filter((_, j) => j !== r.idx))}><X className="size-3.5" /></Button>
                  </span>
                ))}
                {rules.length > 0 && rules.length < 4 && (
                  <Button size="sm" variant="ghost" aria-label={`Add hours on ${WEEKDAYS[d]}`}
                          onClick={() => set("availability", [...v.availability, { weekday: d, start: "13:00", end: "17:00" }])}><Plus className="size-3.5" /></Button>
                )}
              </div>
            );
          })}
        </div>
      </fieldset>
    </Card>
  );
}
