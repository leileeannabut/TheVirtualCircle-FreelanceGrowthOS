import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { gmailReady } from "@/lib/features";
import { cronKey, sendDueEmails } from "@/lib/outreach";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/** Every five minutes, from worker.mjs only. */
export async function POST(req: NextRequest) {
  const got = Buffer.from(req.headers.get("authorization") ?? ""), want = Buffer.from(`Bearer ${cronKey()}`);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return new NextResponse(null, { status: 404 });
  // People who pay yearly get a new month of emails each month.
  const { error } = await createSupabaseAdminClient().rpc("roll_annual_usage_periods");
  if (error) console.error("roll_annual_usage_periods", error.message);
  return NextResponse.json(gmailReady() ? await sendDueEmails() : { sent: 0, failed: 0 });
}
