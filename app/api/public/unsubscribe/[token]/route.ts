import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/** The one-click unsubscribe that Gmail and others show beside an email. */
export async function POST(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { error } = await createSupabaseAdminClient().rpc("unsubscribe_lead", { p_token: (await params).token });
  return new NextResponse(null, { status: error ? 500 : 200 });
}
