import { Markdown } from "@/components/markdown";

export type Signature = { role: string; legal_name: string; email: string; signed_at: string; sha256: string };
const utc = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "long", timeStyle: "short", timeZone: "UTC" }) + " UTC";

/** The document as both sides see and print it. */
export function ContractPaper({ body, sha256, signatures }: { body: string; sha256: string; signatures: Signature[] }) {
  return (
    <article className="rounded-xl border border-neutral-200 bg-white p-6 sm:p-10 print:border-0 print:p-0">
      <Markdown text={body} />
      {signatures.length > 0 && (
        <div className="mt-10 grid gap-8 border-t border-neutral-300 pt-6 sm:grid-cols-2">
          {signatures.map((s) => (
            <div key={s.role} className="break-inside-avoid text-sm">
              <p className="text-neutral-600">{s.role === "provider" ? "Provider" : "Client"}</p>
              <p className="mt-1 border-b border-neutral-400 pb-1 text-3xl break-words italic [font-family:'Snell_Roundhand','Segoe_Script','Brush_Script_MT',cursive]">{s.legal_name}</p>
              <p className="mt-2 font-medium">{s.legal_name}</p>
              <p className="break-all text-neutral-600">{s.email}</p>
              <p className="text-neutral-600">Signed {utc(s.signed_at)}</p>
            </div>
          ))}
        </div>
      )}
      <p className="mt-8 text-xs break-all text-neutral-500">Document fingerprint (SHA-256): {sha256}</p>
    </article>
  );
}
