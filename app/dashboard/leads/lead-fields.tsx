import { Field, input } from "@/components/ui/form";

type Values = Partial<Record<"first_name" | "last_name" | "email" | "company_name" | "title" | "phone" | "linkedin_url" | "opener", string | null>> & { est_value_cents?: number | null };

export function LeadFields({ v = {} }: { v?: Values }) {
  const box = (name: keyof Omit<Values, "est_value_cents">, label: string, type = "text") => (
    <Field label={label}><input name={name} type={type} defaultValue={v[name] ?? ""} maxLength={200} className={input} /></Field>
  );
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {box("first_name", "First name")}{box("last_name", "Last name")}{box("email", "Email", "email")}{box("company_name", "Company")}
      {box("title", "Job title")}{box("phone", "Phone")}{box("linkedin_url", "LinkedIn or website")}
      <Field label="Deal value ($)"><input name="value" inputMode="decimal" defaultValue={v.est_value_cents ? v.est_value_cents / 100 : ""} className={input} /></Field>
      <Field label="Personal opening line" hint="Goes where an outreach email says {{icebreaker}}." className="sm:col-span-2">
        <textarea name="opener" rows={2} maxLength={500} defaultValue={v.opener ?? ""} className={input} />
      </Field>
    </div>
  );
}
