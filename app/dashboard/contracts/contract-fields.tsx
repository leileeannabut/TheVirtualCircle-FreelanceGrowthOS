import { Field, input } from "@/components/ui/form";

export type ContractValues = { title: string; body: string; signer_name: string; signer_email: string; deposit: string; currency: string; lead_id: string; service_package_id: string };

export function ContractFields({ v }: { v: ContractValues }) {
  return (
    <>
      <input type="hidden" name="lead_id" value={v.lead_id} /><input type="hidden" name="service_package_id" value={v.service_package_id} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Title" className="sm:col-span-2"><input name="title" defaultValue={v.title} required maxLength={200} className={input} /></Field>
        <Field label="Client's name"><input name="signer_name" defaultValue={v.signer_name} required maxLength={120} className={input} /></Field>
        <Field label="Client's email"><input name="signer_email" type="email" defaultValue={v.signer_email} required className={input} /></Field>
        <Field label="Deposit" hint="Leave at 0 for no deposit. The client sees your payment details after signing."><input name="deposit" inputMode="decimal" defaultValue={v.deposit} className={input} /></Field>
        <Field label="Currency"><input name="currency" defaultValue={v.currency} maxLength={3} pattern="[A-Za-z]{3}" title="Three letters, for example USD" required className={input} /></Field>
      </div>
      <Field label="Text of the contract" hint="# makes a heading, - makes a list, **two stars** make bold. Read it all and change what does not fit: this is a starting point, not legal advice.">
        <textarea name="body" rows={24} defaultValue={v.body} required maxLength={60000} className={`${input} leading-relaxed`} />
      </Field>
    </>
  );
}
