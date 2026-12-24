"use server";

import { revalidatePath } from "next/cache";
import { failed, str, visitor, type ActionState } from "@/lib/actions";
import { CONSENT, INTENT } from "@/lib/esign";
import { hashToken } from "@/lib/secrets";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export async function signContract(token: string, sha256: string, _: ActionState, f: FormData): Promise<ActionState> {
  if (f.get("agree") !== "on") return { error: "Tick the box to agree to sign electronically." };
  const { ip, ua } = await visitor();
  const { error } = await createSupabaseAdminClient().rpc("sign_contract", { p_token_hash: hashToken(token), p_name: str(f, "name", 120), p_sha: sha256, p_consent: CONSENT, p_intent: INTENT, p_ip: ip, p_ua: ua });
  if (error) return failed(error);
  revalidatePath(`/sign/${token}`);
  return { ok: "Signed. Thank you." };
}
export async function declineContract(token: string): Promise<ActionState> {
  const { ip, ua } = await visitor();
  const { error } = await createSupabaseAdminClient().rpc("decline_contract", { p_token_hash: hashToken(token), p_ip: ip, p_ua: ua });
  if (error) return failed(error);
  revalidatePath(`/sign/${token}`);
  return { ok: "You declined." };
}
