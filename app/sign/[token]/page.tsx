import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { visitor } from "@/lib/actions";
import { CONSENT, INTENT } from "@/lib/esign";
import { hashToken } from "@/lib/secrets";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { formatMoney, readableForeground } from "@/lib/utils";
import { ContractPaper, type Signature } from "@/components/contract-paper";
import { LinkedText } from "@/components/markdown";
import { ActionForm, PrintButton } from "@/components/ui/action-form";
import { Field, input, Panel } from "@/components/ui/form";
import { declineContract, signContract } from "./actions";

// The address is a private key to the document: keep it out of search engines and out of other sites' logs.
export const metadata: Metadata = { title: "Contract", robots: { index: false, follow: false }, referrer: "no-referrer" };

type Doc = { state: string; title: string; body: string; sha256: string; signer_name: string; signer_email: string; deposit_cents: number; currency: string; deposit_paid: boolean;
             provider: string; accent: string | null; payment_details: string | null; signatures: Signature[] };
const CLOSED: Record<string, [string, string]> = {
  expired: ["This link has expired", "Ask the person who sent it for a new one."],
  declined: ["You declined this contract", "Contact the person who sent it if you changed your mind."],
  voided: ["This contract was cancelled", "Contact the person who sent it."],
};

export default async function SignPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { ip, ua } = await visitor();
  const { data, error } = await createSupabaseAdminClient().rpc("open_contract", { p_token_hash: hashToken(token), p_ip: ip, p_ua: ua });
  if (error) throw new Error(error.message);
  const d = data as Doc | null;
  if (!d?.body) {
    const [title, text] = CLOSED[d?.state ?? ""] ?? ["This link does not work", "Ask the person who sent it for a new one."];
    return <main className="grid min-h-screen place-items-center bg-neutral-50 p-6 text-center"><div><h1 className="text-2xl font-semibold">{title}</h1><p className="mt-2">{text}</p></div></main>;
  }
  const accent = d.accent ?? "#0d1b2a", signed = d.state === "signed";
  return (
    <main style={{ "--accent": accent, "--accent-fg": readableForeground(accent) } as CSSProperties} className="min-h-screen bg-neutral-50 px-4 py-8 text-neutral-900 sm:py-12 print:bg-white print:p-0">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4 print:hidden">
          <div><p className="text-neutral-600">From {d.provider}</p><h1 className="text-2xl font-semibold break-words">{d.title}</h1></div><PrintButton />
        </header>
        {signed && (
          <div role="status" className="space-y-3 rounded-xl bg-emerald-50 p-5 text-emerald-950 print:hidden">
            <p className="font-semibold">Signed by both of you. Print or save a copy for yourself.</p>
            {d.deposit_cents > 0 && !d.deposit_paid && <div className="space-y-1"><p>A deposit of <strong>{formatMoney(d.deposit_cents, d.currency)}</strong> is due.</p>
              {d.payment_details ? <LinkedText text={d.payment_details} /> : <p>{d.provider} will tell you how to pay.</p>}</div>}
          </div>
        )}
        <ContractPaper body={d.body} sha256={d.sha256} signatures={d.signatures} />
        {!signed && (
          <div className="print:hidden"><Panel title="Sign this contract" hint={`Read all of it first. You are signing as ${d.signer_email}.`}>
            <ActionForm action={signContract.bind(null, token, d.sha256)} submit="Sign contract" variant="accent" size="lg">
              <Field label="Your full legal name"><input name="name" required maxLength={120} autoComplete="name" className={input} /></Field>
              <label className="flex gap-3"><input type="checkbox" name="agree" className="mt-1 size-5 shrink-0" /><span>{CONSENT} {INTENT}</span></label>
            </ActionForm>
            <ActionForm action={declineContract.bind(null, token)} submit="I don't want to sign" variant="ghost" size="sm" confirm="Decline this contract?" className="mt-4 space-y-2" />
          </Panel></div>
        )}
      </div>
    </main>
  );
}
