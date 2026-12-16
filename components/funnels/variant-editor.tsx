"use client";

import { useMemo, useState, useTransition, type ButtonHTMLAttributes, type CSSProperties } from "react";
import { ArrowDown, ArrowUp, Check, GripVertical, Loader2, Plus, Trash2 } from "lucide-react";
import { saveVariantContent } from "@/app/dashboard/funnels/actions";
import { BLOCK_LIBRARY, type Block, type BlockType, type FormField } from "@/lib/funnels/blocks";
import { cn, accessibleTextColor, readableForeground } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { BlockRenderer, type RenderContext } from "./block-renderer";

const FONT: Record<string, { heading: string; body: string }> = {
  modern: { heading: "ui-sans-serif, system-ui, sans-serif", body: "ui-sans-serif, system-ui, sans-serif" },
  classic: { heading: "Georgia, serif", body: "ui-sans-serif, system-ui, sans-serif" },
  editorial: { heading: "'Iowan Old Style', Palatino, serif", body: "'Iowan Old Style', Palatino, serif" },
  friendly: { heading: "ui-rounded, system-ui, sans-serif", body: "ui-sans-serif, system-ui, sans-serif" },
};

interface Props {
  stepId: string;
  stepKind: string;
  variants: { id: string; label: string; weight: number; isActive: boolean; blocks: Block[] }[];
  theme: { accent: string; font: string };
  packages: RenderContext["packages"];
  storefrontSlug: string;
  funnelSlug: string;
}

export function VariantEditor({ stepId, variants, theme, packages, storefrontSlug, funnelSlug }: Props) {
  const [activeId, setActiveId] = useState(variants[0]?.id ?? "");
  const [drafts, setDrafts] = useState(() => Object.fromEntries(variants.map((v) => [v.id, v.blocks])));
  const [selected, setSelected] = useState<string | null>(variants[0]?.blocks[0]?.id ?? null);
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const [status, setStatus] = useState<{ kind: "saved" | "error"; message?: string } | null>(null);
  const [saving, startSaving] = useTransition();

  const blocks = drafts[activeId] ?? [];
  const setBlocks = (next: Block[]) => {
    setDrafts((d) => ({ ...d, [activeId]: next }));
    setDirty((d) => ({ ...d, [activeId]: true }));
    setStatus(null);
  };
  const update = (id: string, patch: Partial<Block>) =>
    setBlocks(blocks.map((b) => (b.id === id ? ({ ...b, ...patch } as Block) : b)));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= blocks.length) return;
    const next = [...blocks];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setBlocks(next);
  };
  const add = (type: BlockType) => {
    const b = BLOCK_LIBRARY.find((x) => x.type === type)!.make();
    setBlocks([...blocks, b]);
    setSelected(b.id);
  };
  const save = () => startSaving(async () => {
    const r = await saveVariantContent(activeId, { blocks });
    if (r.ok) { setDirty((d) => ({ ...d, [activeId]: false })); setStatus({ kind: "saved" }); }
    else setStatus({ kind: "error", message: r.message });
  });

  const previewStyle = useMemo(() => ({
    "--accent": theme.accent, "--accent-fg": readableForeground(theme.accent), "--accent-text": accessibleTextColor(theme.accent),
    "--font-heading": (FONT[theme.font] ?? FONT.modern!).heading, "--font-body": (FONT[theme.font] ?? FONT.modern!).body,
  }) as CSSProperties, [theme]);

  const ctx: RenderContext = { mode: "preview", nextHref: null, stepId, variantId: activeId, storefrontSlug, funnelSlug, packages };

  return (
    <div className="grid gap-6 xl:grid-cols-[26rem_1fr]">
      {/* ── Left: structure + block settings ───────────────────────────── */}
      <div className="space-y-4">
        {variants.length > 1 && (
          <div role="tablist" className="flex gap-2">
            {variants.map((v) => (
              <button key={v.id} role="tab" aria-selected={v.id === activeId} onClick={() => setActiveId(v.id)}
                      className={cn("rounded-lg border px-3 py-1.5 text-sm", v.id === activeId ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-300 bg-white")}>
                Variant {v.label} · {v.weight}%{dirty[v.id] ? " •" : ""}
              </button>
            ))}
          </div>
        )}

        <ol className="space-y-2">
          {blocks.map((b, i) => (
            <li key={b.id} className={cn("rounded-xl border bg-white", selected === b.id ? "border-brand-600 ring-1 ring-brand-600" : "border-neutral-200")}>
              <div className="flex items-center gap-2 px-3 py-2">
                <GripVertical className="size-4 text-neutral-300" aria-hidden />
                <button className="flex-1 truncate text-left text-sm" onClick={() => setSelected(selected === b.id ? null : b.id)}>
                  <span className="font-medium">{BLOCK_LIBRARY.find((x) => x.type === b.type)?.label}</span>
                  <span className="ml-2 text-neutral-500">{summary(b)}</span>
                </button>
                <IconBtn label="Move up" onClick={() => move(i, -1)} disabled={i === 0}><ArrowUp className="size-3.5" /></IconBtn>
                <IconBtn label="Move down" onClick={() => move(i, 1)} disabled={i === blocks.length - 1}><ArrowDown className="size-3.5" /></IconBtn>
                <IconBtn label="Delete block" onClick={() => setBlocks(blocks.filter((x) => x.id !== b.id))}><Trash2 className="size-3.5" /></IconBtn>
              </div>
              {selected === b.id && (
                <div className="space-y-3 border-t border-neutral-100 p-3">
                  <BlockFields block={b} packages={packages} onChange={(patch) => update(b.id, patch)} />
                </div>
              )}
            </li>
          ))}
        </ol>

        <label className="flex items-center gap-2 text-sm">
          <Plus className="size-4 text-neutral-500" aria-hidden />
          <select className="flex-1 rounded-lg border border-neutral-300 bg-white px-3 py-2" value=""
                  onChange={(e) => e.target.value && add(e.target.value as BlockType)} aria-label="Add block">
            <option value="">Add a block…</option>
            {BLOCK_LIBRARY.map((x) => <option key={x.type} value={x.type}>{x.label}</option>)}
          </select>
        </label>

        <div className="sticky bottom-4 flex items-center gap-3 rounded-xl border border-neutral-200 bg-white p-3 shadow-sm">
          <Button onClick={save} disabled={saving || !dirty[activeId]}>
            {saving && <Loader2 className="size-4 animate-spin" />} Save variant {variants.find((v) => v.id === activeId)?.label}
          </Button>
          {status?.kind === "saved" && <span className="inline-flex items-center gap-1 text-sm text-emerald-700"><Check className="size-4" /> Saved — live now</span>}
          {status?.kind === "error" && <span role="alert" className="text-sm text-red-600">{status.message}</span>}
        </div>
      </div>

      {/* ── Right: live preview in the VA's brand ───────────────────────── */}
      <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
        <div className="flex items-center gap-1.5 border-b border-neutral-100 bg-neutral-50 px-4 py-2">
          <span className="size-2.5 rounded-full bg-neutral-300" /><span className="size-2.5 rounded-full bg-neutral-300" /><span className="size-2.5 rounded-full bg-neutral-300" />
          <span className="ml-3 text-xs text-neutral-500">Preview</span>
        </div>
        <div style={previewStyle} className="mx-auto max-w-2xl px-6 py-12 [font-family:var(--font-body)]">
          {blocks.length ? <BlockRenderer blocks={blocks} ctx={ctx} /> : <p className="text-center text-neutral-500">Add a block to start designing this page.</p>}
        </div>
      </div>
    </div>
  );
}

function summary(b: Block) {
  switch (b.type) {
    case "eyebrow": case "headline": case "text": return b.text.slice(0, 40);
    case "bullets": return `${b.items.length} items`;
    case "form": return `${b.fields.length} fields`;
    case "cta": case "booking": case "package_offer": case "lead_magnet_download": return b.label;
    case "testimonial": return b.author;
    case "video": return b.url ? b.url.replace(/^https?:\/\//, "").slice(0, 30) : "no link yet";
    case "image": return b.path || "no image";
  }
}

function BlockFields({ block: b, packages, onChange }: {
  block: Block; packages: RenderContext["packages"]; onChange: (patch: Partial<Block>) => void;
}) {
  switch (b.type) {
    case "eyebrow": return <TextField label="Text" value={b.text} onChange={(text) => onChange({ text })} />;
    case "headline": return (<>
      <TextField label="Headline" value={b.text} multiline onChange={(text) => onChange({ text })} />
      <Select label="Size" value={b.size} options={[["xl", "Page title"], ["lg", "Section title"]]} onChange={(size) => onChange({ size: size as "xl" | "lg" })} />
    </>);
    case "text": return <TextField label="Paragraph" value={b.text} multiline onChange={(text) => onChange({ text })} />;
    case "bullets": return <TextField label="Items (one per line)" value={b.items.join("\n")} multiline onChange={(v) => onChange({ items: v.split("\n").filter(Boolean) })} />;
    case "image": return (<>
      <TextField label="Image path or URL" value={b.path} onChange={(path) => onChange({ path })} />
      <TextField label="Alt text" value={b.alt} onChange={(alt) => onChange({ alt })} />
    </>);
    case "video": return <TextField label="YouTube, Vimeo or Loom link" value={b.url} onChange={(url) => onChange({ url })} />;
    case "testimonial": return (<>
      <TextField label="Quote" value={b.quote} multiline onChange={(quote) => onChange({ quote })} />
      <TextField label="Author" value={b.author} onChange={(author) => onChange({ author })} />
      <TextField label="Role" value={b.role ?? ""} onChange={(role) => onChange({ role })} />
    </>);
    case "cta": return (<>
      <TextField label="Button label" value={b.label} onChange={(label) => onChange({ label })} />
      <Select label="On click" value={b.action} options={[["next", "Go to next step"], ["booking", "Open scheduler"]]} onChange={(action) => onChange({ action: action as "next" | "booking" })} />
    </>);
    case "booking": case "lead_magnet_download":
      return <TextField label="Button label" value={b.label} onChange={(label) => onChange({ label })} />;
    case "package_offer": return (<>
      <Select label="Package" value={b.packageId ?? ""} options={[["", "First active package"], ...packages.map((p) => [p.id, p.name] as [string, string])]}
              onChange={(v) => onChange({ packageId: v || null })} />
      <TextField label="Button label" value={b.label} onChange={(label) => onChange({ label })} />
    </>);
    case "form": return (<>
      <FormFieldsEditor fields={b.fields} onChange={(fields) => onChange({ fields })} />
      <TextField label="Submit button" value={b.submitLabel} onChange={(submitLabel) => onChange({ submitLabel })} />
      <TextField label="Consent / privacy note" value={b.consentText ?? ""} multiline onChange={(consentText) => onChange({ consentText })} />
    </>);
  }
}

function FormFieldsEditor({ fields, onChange }: { fields: FormField[]; onChange: (f: FormField[]) => void }) {
  const set = (i: number, patch: Partial<FormField>) => onChange(fields.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const locked = (f: FormField) => f.name === "email" || f.name === "name"; // map to the CRM lead
  return (
    <div className="space-y-2">
      <div className="text-xs font-medium text-neutral-600">Fields</div>
      {fields.map((f, i) => (
        <div key={i} className="space-y-2 rounded-lg bg-neutral-50 p-2">
          <div className="flex gap-2">
            <input aria-label="Field label" value={f.label} onChange={(e) => set(i, locked(f) ? { label: e.target.value }
                     : { label: e.target.value, name: e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "field" })}
                   className="min-w-0 flex-1 rounded border border-neutral-300 px-2 py-1 text-sm" />
            <select aria-label="Field type" value={f.type} disabled={locked(f)} onChange={(e) => set(i, { type: e.target.value as FormField["type"] })}
                    className="rounded border border-neutral-300 px-1 text-sm">
              {["text", "email", "tel", "textarea", "select", "radio"].map((t) => <option key={t}>{t}</option>)}
            </select>
            <button type="button" aria-label="Remove field" disabled={f.name === "email"} onClick={() => onChange(fields.filter((_, j) => j !== i))}
                    className="text-neutral-500 hover:text-red-600 disabled:opacity-30"><Trash2 className="size-3.5" /></button>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <label className="flex items-center gap-1"><input type="checkbox" checked={f.required} onChange={(e) => set(i, { required: e.target.checked })} /> Required</label>
            <span className="text-neutral-500">key: {f.name}</span>
          </div>
          {(f.type === "radio" || f.type === "select") && (
            <input aria-label="Options" placeholder="Options, comma-separated" value={f.options?.join(", ") ?? ""}
                   onChange={(e) => set(i, { options: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })}
                   className="w-full rounded border border-neutral-300 px-2 py-1 text-xs" />
          )}
        </div>
      ))}
      <button type="button" onClick={() => onChange([...fields, { name: `question_${fields.length + 1}`, label: "New question", type: "text", required: false }])}
              className="text-xs font-medium text-brand-700 hover:underline">+ Add field</button>
    </div>
  );
}

function TextField({ label, value, onChange, multiline }: { label: string; value: string; onChange: (v: string) => void; multiline?: boolean }) {
  const cls = "mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none";
  return (
    <label className="block text-xs font-medium text-neutral-600">{label}
      {multiline ? <textarea rows={3} value={value} onChange={(e) => onChange(e.target.value)} className={cls} />
                 : <input value={value} onChange={(e) => onChange(e.target.value)} className={cls} />}
    </label>
  );
}

function Select({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <label className="block text-xs font-medium text-neutral-600">{label}
      <select value={value} onChange={(e) => onChange(e.target.value)} className="mt-1 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm">
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}

function IconBtn({ label, children, ...props }: { label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" aria-label={label} title={label} className="rounded p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800 disabled:opacity-30" {...props}>{children}</button>;
}
