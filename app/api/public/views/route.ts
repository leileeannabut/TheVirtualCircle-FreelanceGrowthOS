import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|linkedinbot|embedly|headless|lighthouse/i;

const body = z.object({
  storefrontId: z.uuid(),
  t: z.string().regex(/^[a-f0-9]{18}$/).nullish(),
  path: z.string().max(300).nullish(),
  referrer: z.string().max(1000).nullish(),
  utmSource: z.string().max(100).nullish(),
  utmCampaign: z.string().max(100).nullish(),
});

/** Storefront view beacon. Stores a salted daily visitor hash — never raw IPs. */
export async function POST(req: NextRequest) {
  const ua = req.headers.get("user-agent") ?? "";
  if (BOT_UA.test(ua)) return new NextResponse(null, { status: 204 });

  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new NextResponse(null, { status: 400 });
  const v = parsed.data;

  const admin = createSupabaseAdminClient();
  const { data: sf } = await admin.from("storefronts").select("id, workspace_id")
    .eq("id", v.storefrontId).eq("is_published", true).maybeSingle();
  if (!sf) return new NextResponse(null, { status: 204 });

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const day = new Date().toISOString().slice(0, 10);
  const visitorHash = createHash("sha256").update(`${ip}|${ua}|${day}|${process.env.SUPABASE_SERVICE_ROLE_KEY}`).digest("hex");

  let leadId: string | null = null;
  if (v.t) {
    const { data: lead } = await admin.from("leads").select("id")
      .eq("workspace_id", sf.workspace_id).eq("tracking_token", v.t).maybeSingle();
    leadId = lead?.id ?? null;
  }

  let referrerHost: string | null = null;
  try { referrerHost = v.referrer ? new URL(v.referrer).hostname : null; } catch { /* ignore */ }

  await admin.from("storefront_views").insert({
    workspace_id: sf.workspace_id,
    storefront_id: sf.id,
    path: v.path,
    referrer_host: referrerHost,
    utm_source: v.utmSource,
    utm_campaign: v.utmCampaign,
    visitor_hash: visitorHash,
    lead_id: leadId,
  });
  // Phase 2: when leadId is set, also insert message_events(kind='storefront_visit') for the
  // latest outbound message to that lead → powers "clicked through to your profile" in the inbox.

  return new NextResponse(null, { status: 204 });
}
