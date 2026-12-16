import { z } from "zod";

/**
 * Funnel page content = an ordered list of typed blocks, stored as JSON on each
 * step variant. The same schema validates editor saves AND public renders, so a
 * malformed or malicious payload can never reach the page. There is no raw-HTML block.
 */
const text = (max: number) => z.string().trim().max(max);

export const formFieldSchema = z.object({
  name: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, "lowercase letters, digits, underscores"),
  label: text(120).min(1),
  type: z.enum(["text", "email", "tel", "textarea", "select", "radio"]),
  required: z.boolean().default(false),
  placeholder: text(120).optional(),
  options: z.array(text(80).min(1)).max(12).optional(),
});
export type FormField = z.infer<typeof formFieldSchema>;

export const blockSchema = z.discriminatedUnion("type", [
  z.object({ id: z.string(), type: z.literal("eyebrow"), text: text(80) }),
  z.object({ id: z.string(), type: z.literal("headline"), text: text(160), size: z.enum(["xl", "lg"]).default("xl") }),
  z.object({ id: z.string(), type: z.literal("text"), text: text(2000) }),
  z.object({ id: z.string(), type: z.literal("bullets"), items: z.array(text(200)).max(12) }),
  z.object({ id: z.string(), type: z.literal("image"), path: text(500), alt: text(200).default("") }),
  z.object({ id: z.string(), type: z.literal("video"), url: z.union([z.url(), z.literal("")]) }),   // "" = not set yet
  z.object({ id: z.string(), type: z.literal("testimonial"), quote: text(600), author: text(80), role: text(120).optional() }),
  z.object({
    id: z.string(), type: z.literal("form"),
    fields: z.array(formFieldSchema).min(1).max(12),
    submitLabel: text(60).default("Continue"),
    consentText: text(400).optional(),        // shown under the button (e.g. "We'll email you the guide + tips. Unsubscribe anytime.")
  }),
  z.object({ id: z.string(), type: z.literal("cta"), label: text(60), action: z.enum(["next", "booking"]) }),
  z.object({ id: z.string(), type: z.literal("booking"), label: text(60).default("Choose a time") }),
  z.object({ id: z.string(), type: z.literal("package_offer"), packageId: z.uuid().nullable(), label: text(60).default("Get started") }),
  z.object({ id: z.string(), type: z.literal("lead_magnet_download"), label: text(60).default("Download your free guide") }),
]);
export type Block = z.infer<typeof blockSchema>;
export type BlockType = Block["type"];
/** A block without its id (distributes over the union, unlike a plain Omit). */
export type BlockDraft = Block extends infer B ? (B extends Block ? Omit<B, "id"> : never) : never;

export const variantContentSchema = z.object({ blocks: z.array(blockSchema).max(40) });
export type VariantContent = z.infer<typeof variantContentSchema>;

/** Lenient parse for rendering: drop invalid blocks instead of failing the whole page. */
export function parseBlocksForRender(content: unknown): Block[] {
  const raw = (content as { blocks?: unknown[] } | null)?.blocks;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((b) => {
    const r = blockSchema.safeParse(b);
    return r.success ? [r.data] : [];
  });
}

export const BLOCK_LIBRARY: { type: BlockType; label: string; make: () => Block }[] = [
  { type: "eyebrow", label: "Eyebrow", make: () => ({ id: bid(), type: "eyebrow", text: "For busy founders" }) },
  { type: "headline", label: "Headline", make: () => ({ id: bid(), type: "headline", text: "Your headline", size: "xl" }) },
  { type: "text", label: "Paragraph", make: () => ({ id: bid(), type: "text", text: "Tell visitors why this matters." }) },
  { type: "bullets", label: "Bullet list", make: () => ({ id: bid(), type: "bullets", items: ["First benefit", "Second benefit"] }) },
  { type: "image", label: "Image", make: () => ({ id: bid(), type: "image", path: "", alt: "" }) },
  { type: "video", label: "Video", make: () => ({ id: bid(), type: "video", url: "" }) },
  { type: "testimonial", label: "Testimonial", make: () => ({ id: bid(), type: "testimonial", quote: "Working together changed my week.", author: "Client name" }) },
  { type: "form", label: "Form", make: () => ({ id: bid(), type: "form", submitLabel: "Continue", fields: [
      { name: "name", label: "First name", type: "text", required: true },
      { name: "email", label: "Email", type: "email", required: true }] }) },
  { type: "cta", label: "Button", make: () => ({ id: bid(), type: "cta", label: "Continue", action: "next" }) },
  { type: "booking", label: "Booking", make: () => ({ id: bid(), type: "booking", label: "Choose a time" }) },
  { type: "package_offer", label: "Package offer", make: () => ({ id: bid(), type: "package_offer", packageId: null, label: "Get started" }) },
  { type: "lead_magnet_download", label: "Lead magnet download", make: () => ({ id: bid(), type: "lead_magnet_download", label: "Download your free guide" }) },
];

export function bid() {
  return Math.random().toString(36).slice(2, 10);
}

// ── Step routing ─────────────────────────────────────────────────────────────
export const stepSettingsSchema = z.object({
  next: z.string().optional(),
  qualify: z.object({
    rules: z.array(z.object({ field: z.string(), anyOf: z.array(z.string()).min(1) })).min(1),
    onFail: z.string(),
  }).optional(),
});
export type StepSettings = z.infer<typeof stepSettingsSchema>;

/** All rules must pass for a submission to be qualified. */
export function isQualified(settings: StepSettings, answers: Record<string, string>) {
  if (!settings.qualify) return null;
  return settings.qualify.rules.every((r) => r.anyOf.includes(answers[r.field] ?? ""));
}
