"use server";

import { createHash, randomBytes } from "node:crypto";
import { getVisitorId } from "@/lib/funnels/public";
import { z } from "zod";
import { createSupabaseAdminClient, createSupabasePublicClient } from "@/lib/supabase/server";

export type Slot = { start: string; end: string };

const slotsInput = z.object({
  storefrontId: z.uuid(),
  from: z.iso.date(),
  days: z.number().int().min(1).max(14),
});

/** Open discovery-call slots (computed in SQL in the VA's timezone, minus existing bookings). */
export async function getAvailableSlots(input: z.input<typeof slotsInput>): Promise<Slot[]> {
  const { storefrontId, from, days } = slotsInput.parse(input);
  const supabase = createSupabasePublicClient();
  const { data, error } = await supabase.rpc("get_available_slots", {
    p_storefront: storefrontId, p_from: from, p_days: days,
  });
  if (error) throw new Error("Could not load availability");
  return (data as { slot_start: string; slot_end: string }[]).map((r) => ({ start: r.slot_start, end: r.slot_end }));
}

const bookingInput = z.object({
  storefrontId: z.uuid(),
  startsAt: z.iso.datetime({ offset: true }),
  name: z.string().trim().min(2).max(120),
  email: z.email().max(254),
  company: z.string().trim().max(160).optional().default(""),
  notes: z.string().trim().max(2000).optional().default(""),
  packageName: z.string().trim().max(160).optional().default(""),
  website: z.string().max(0, "bot"), // honeypot: real users never fill this hidden field
  funnelStepId: z.uuid().optional(),
  funnelVariantId: z.uuid().optional(),
});

export type BookingState =
  | { status: "idle" }
  | { status: "success"; startsAt: string }
  | { status: "error"; message: string; fieldErrors?: Record<string, string[]> };

export async function bookDiscoveryCall(_prev: BookingState, formData: FormData): Promise<BookingState> {
  const parsed = bookingInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { status: "error", message: "Please check the highlighted fields.",
             fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
  }
  const b = parsed.data;
  // TODO(phase-1): verify Cloudflare Turnstile token + per-IP rate limit (Upstash) before writing.

  const manageToken = randomBytes(24).toString("base64url");
  const manageTokenHash = createHash("sha256").update(manageToken).digest("hex");
  const notes = [b.packageName && `Interested in: ${b.packageName}`, b.notes].filter(Boolean).join("\n\n");

  const admin = createSupabaseAdminClient();
  const { error } = await admin.rpc("book_discovery_call", {
    p_storefront: b.storefrontId,
    p_starts_at: b.startsAt,
    p_name: b.name,
    p_email: b.email,
    p_company: b.company || null,
    p_notes: notes || null,
    p_manage_token_hash: manageTokenHash,
  });

  if (error) {
    // P0003 = slot no longer offered; 23P01 = exclusion-constraint race with another booking.
    if (error.code === "P0003" || error.code === "23P01") {
      return { status: "error", message: "That time was just taken. Please pick another slot." };
    }
    return { status: "error", message: "Something went wrong. Please try again." };
  }

  // Funnel attribution: count the booking as this step's conversion (recorded server-side, not client-reported).
  const visitorId = b.funnelStepId ? await getVisitorId() : null;
  if (b.funnelStepId && visitorId) {
    await admin.rpc("record_funnel_event", {
      p_step: b.funnelStepId, p_variant: b.funnelVariantId ?? null, p_visitor: visitorId, p_kind: "book",
    });
  }

  // TODO(phase-1): enqueue confirmation emails (invitee + VA) with .ics and the manage link:
  //   `${origin}/booking/${manageToken}` — only the hash is stored.
  return { status: "success", startsAt: b.startsAt };
}
