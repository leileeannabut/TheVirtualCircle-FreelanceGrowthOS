import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { VISITOR_COOKIE } from "@/lib/funnels/public";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|linkedinbot|embedly|headless|lighthouse/i;
const body = z.object({ stepId: z.uuid(), variantId: z.uuid(), utmSource: z.string().max(100).nullish() });

/** Funnel step view. Only `view` is client-reportable; submits/bookings are recorded server-side. */
export async function POST(req: NextRequest) {
  if (BOT_UA.test(req.headers.get("user-agent") ?? "")) return new NextResponse(null, { status: 204 });
  const visitor = req.cookies.get(VISITOR_COOKIE)?.value;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !visitor || !/^[0-9a-f-]{36}$/i.test(visitor)) return new NextResponse(null, { status: 400 });

  await createSupabaseAdminClient().rpc("record_funnel_event", {
    p_step: parsed.data.stepId, p_variant: parsed.data.variantId, p_visitor: visitor,
    p_kind: "view", p_utm_source: parsed.data.utmSource ?? null,
  });
  return new NextResponse(null, { status: 204 });
}
