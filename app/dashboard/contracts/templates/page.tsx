import Link from "next/link";
import { requireWorkspace } from "@/lib/dashboard";
import { PLANS } from "@/lib/plans";
import { ActionForm } from "@/components/ui/action-form";
import { Field, input, PageHeader, Panel } from "@/components/ui/form";
import { deleteTemplate, saveTemplate } from "../actions";

export const metadata = { title: "My templates · The Virtual Circle" };

export default async function TemplatesPage() {
  const { supabase, workspace } = await requireWorkspace();
  const { data } = await supabase.from("document_templates").select("id, name, body_markdown").eq("workspace_id", workspace.id).order("name");
  const fields = (t?: { name: string; body_markdown: string }) => (
    <>
      <Field label="Name"><input name="name" defaultValue={t?.name} required maxLength={120} className={input} /></Field>
      <Field label="Text" hint="Filled in for you: {{provider_name}}, {{client_name}}, {{date}}, {{services}}, {{price}}, {{deposit}}"><textarea name="body" rows={14} defaultValue={t?.body_markdown} required maxLength={60000} className={input} /></Field>
    </>
  );
  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader back={<Link href="/dashboard/contracts" className="hover:underline">← Contracts</Link>} title="My templates" hint="Your own contract texts, ready to fill in." />
      {!PLANS[workspace.plan_tier].customSowTemplates ? <Panel><p className="text-sm">Your own templates are part of the Agency plan. <Link href="/dashboard/billing" className="font-medium underline">Compare plans</Link></p></Panel> : (
        <Panel title="New template"><ActionForm action={saveTemplate.bind(null, null)} submit="Save template" clear>{fields()}</ActionForm></Panel>
      )}
      {data?.map((t) => (
        <details key={t.id} className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm"><summary className="cursor-pointer font-semibold">{t.name}</summary>
          <ActionForm action={saveTemplate.bind(null, t.id)} submit="Save" className="mt-4 space-y-4">{fields(t)}</ActionForm>
          <ActionForm action={deleteTemplate.bind(null, t.id)} submit="Delete" size="sm" variant="ghost" confirm={`Delete “${t.name}”?`} className="mt-3 space-y-2" />
        </details>
      ))}
    </div>
  );
}
