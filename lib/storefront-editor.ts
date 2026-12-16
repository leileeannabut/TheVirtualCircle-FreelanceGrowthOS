import { z } from "zod";

/** Shared by the editor (client-side hints) and saveStorefront (authoritative check). */
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
export const FONT_PRESETS = [
  { value: "modern", label: "Modern", sample: "font-sans" },
  { value: "classic", label: "Classic", sample: "font-serif" },
  { value: "editorial", label: "Editorial", sample: "font-serif italic" },
  { value: "friendly", label: "Friendly", sample: "font-sans tracking-wide" },
] as const;
export const ACCENTS = ["#0D1B2A", "#1B263B", "#C5A059", "#E11D48", "#EA580C", "#059669", "#0891B2", "#0F172A"];
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");

export const packageSchema = z.object({
  id: z.uuid().nullable(),
  name: z.string().trim().min(2, "Package name is too short").max(80),
  description: z.string().trim().max(400),
  billing: z.enum(["hourly", "monthly_retainer", "one_time"]),
  hours_per_month: z.number().min(1).max(400).nullable(),
  price_cents: z.number().int().min(0).max(10_000_000),
  features: z.array(z.string().trim().min(1).max(120)).max(10),
  deposit_percent: z.number().int().min(0).max(100),
  is_featured: z.boolean(),
});

export const editorSchema = z.object({
  slug: z.string().trim().toLowerCase().regex(SLUG_RE, "3–40 lowercase letters, numbers or dashes"),
  display_name: z.string().trim().min(2).max(80),
  headline: z.string().trim().min(5, "Add a headline").max(90),
  value_proposition: z.string().trim().max(240),
  bio: z.string().trim().max(1500),
  location: z.string().trim().max(80),
  timezone: z.string().refine((tz) => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; } }, "Unknown timezone"),
  video_url: z.union([z.literal(""), z.url().max(500)]),
  headshot_path: z.string().max(300),
  accent_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  font_preset: z.enum(["modern", "classic", "editorial", "friendly"]),
  seo_title: z.string().trim().max(70),
  seo_description: z.string().trim().max(160),
  booking_enabled: z.boolean(),
  booking_duration_min: z.number().int().min(15).max(120),
  booking_buffer_min: z.number().int().min(0).max(120),
  booking_notice_hours: z.number().int().min(0).max(168),
  booking_horizon_days: z.number().int().min(1).max(90),
  is_published: z.boolean(),
  packages: z.array(packageSchema).max(6),
  tools: z.array(z.string()).max(30),
  availability: z.array(z.object({ weekday: z.number().int().min(0).max(6), start: time, end: time }))
    .max(28)
    .refine((rules) => rules.every((r) => r.end > r.start), "Each block must end after it starts"),
});

export type EditorValues = z.infer<typeof editorSchema>;
export type EditorPackage = z.infer<typeof packageSchema>;
