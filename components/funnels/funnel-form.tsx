"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { submitFunnelStep, type FunnelSubmitState } from "@/app/[slug]/f/actions";
import type { Block } from "@/lib/funnels/blocks";
import { Button } from "@/components/ui/button";
import type { RenderContext } from "./block-renderer";

type FormBlock = Extract<Block, { type: "form" }>;

export function FunnelForm({ block, ctx }: { block: FormBlock; ctx: RenderContext }) {
  const router = useRouter();
  const [state, action, pending] = useActionState<FunnelSubmitState, FormData>(submitFunnelStep, { status: "idle" });
  const preview = ctx.mode === "preview";

  useEffect(() => {
    if (state.status === "success" && state.redirectTo) router.push(state.redirectTo);
  }, [state, router]);

  const err = (name: string) => (state.status === "error" ? state.fieldErrors?.[name]?.[0] : undefined);
  const input = "mt-1 w-full rounded-xl border border-neutral-300 px-4 py-3 text-base focus:border-[var(--accent)] focus:outline-none aria-[invalid=true]:border-red-500";

  return (
    <form action={preview ? undefined : action} onSubmit={preview ? (e) => e.preventDefault() : undefined}
          className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm">
      <input type="hidden" name="__storefront" value={ctx.storefrontSlug} />
      <input type="hidden" name="__funnel" value={ctx.funnelSlug} />
      <input type="hidden" name="__step" value={ctx.stepId} />
      <input type="hidden" name="__variant" value={ctx.variantId} />
      <input type="text" name="__website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden defaultValue="" />

      {block.fields.map((f) => (
        <div key={f.name} className="text-sm">
          {f.type === "radio" ? (
            <fieldset>
              <legend className="font-medium">{f.label}{f.required && <span className="text-red-600"> *</span>}</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {f.options?.map((o) => (
                  <label key={o} className="flex cursor-pointer items-center gap-2 rounded-xl border border-neutral-300 px-4 py-3 has-[:checked]:border-[var(--accent)] has-[:checked]:ring-1 has-[:checked]:ring-[var(--accent)]">
                    <input type="radio" name={f.name} value={o} required={f.required} className="accent-[var(--accent)]" /> {o}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <label className="block">
              <span className="font-medium">{f.label}{f.required && <span className="text-red-600"> *</span>}</span>
              {f.type === "textarea" ? (
                <textarea name={f.name} required={f.required} placeholder={f.placeholder} rows={4} maxLength={2000} aria-invalid={!!err(f.name)} className={input} />
              ) : f.type === "select" ? (
                <select name={f.name} required={f.required} aria-invalid={!!err(f.name)} className={input} defaultValue="">
                  <option value="" disabled>Select…</option>
                  {f.options?.map((o) => <option key={o}>{o}</option>)}
                </select>
              ) : (
                <input name={f.name} type={f.type} required={f.required} placeholder={f.placeholder} aria-invalid={!!err(f.name)}
                       autoComplete={f.type === "email" ? "email" : f.name === "name" ? "given-name" : undefined} className={input} />
              )}
            </label>
          )}
          {err(f.name) && <p className="mt-1 text-xs text-red-600">{err(f.name)}</p>}
        </div>
      ))}

      {state.status === "error" && !state.fieldErrors && <p role="alert" className="text-sm text-red-600">{state.message}</p>}
      <Button type="submit" variant="accent" size="lg" className="w-full" disabled={pending}>
        {pending && <Loader2 className="size-4 animate-spin" />} {block.submitLabel}
      </Button>
      {block.consentText && <p className="text-center text-xs text-neutral-500">{block.consentText}</p>}
    </form>
  );
}
