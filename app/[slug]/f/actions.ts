"use server";

import { z } from "zod";
import { blockSchema, isQualified, parseBlocksForRender, type FormField } from "@/lib/funnels/blocks";
import { funnelBasePath, getPublicFunnel, getVisitorId, nextStepSlug } from "@/lib/funnels/public";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export type FunnelSubmitState =
  | { status: "idle" }
  | { status: "success"; redirectTo: string | null }
  | { status: "error"; message: string; fieldErrors?: Record<string, string[]> };

const meta = z.object({
  __storefront: z.string().regex(/^[a-z0-9-]{1,40}$/i),
  __funnel: z.string().regex(/^[a-z0-9-]{1,40}$/i),
  __step: z.uuid(),
  __variant: z.uuid(),
  __website: z.string().max(0), // honeypot
});

/**
 * Opt-in / application submit. The form schema is rebuilt server-side from the
 * PUBLISHED variant — client-sent field definitions are never trusted.
 */
export async function submitFunnelStep(_prev: FunnelSubmitState, formData: FormData): Promise<FunnelSubmitState> {
  const raw = Object.fromEntries(formData) as Record<string, string>;
  const m = meta.safeParse(raw);
  if (!m.success) return { status: "error", message: "Something went wrong. Please refresh and try again." };

  const visitorId = await getVisitorId();
  if (!visitorId) return { status: "error", message: "Please enable cookies and try again." };

  const funnel = await getPublicFunnel(m.data.__storefront, m.data.__funnel);
  const step = funnel?.steps.find((s) => s.id === m.data.__step);
  const variant = step?.variants.find((v) => v.id === m.data.__variant);
  if (!funnel || !step || !variant) return { status: "error", message: "This page is no longer available." };

  const form = parseBlocksForRender(variant.content).find((b): b is Extract<z.infer<typeof blockSchema>, { type: "form" }> => b.type === "form");
  if (!form) return { status: "error", message: "This page has no form." };

  const parsed = buildFieldSchema(form.fields).safeParse(raw);
  if (!parsed.success) {
    return { status: "error", message: "Please check the highlighted fields.",
             fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
  }
  const answers = parsed.data;
  const qualified = isQualified(step.settings ?? {}, answers);
  // TODO(phase-2): Turnstile + per-IP rate limit, same as the booking action.

  const { error } = await createSupabaseAdminClient().rpc("submit_funnel_step", {
    p_step: step.id,
    p_variant: variant.id,
    p_visitor: visitorId,
    p_name: answers.name ?? null,
    p_email: answers.email ?? null,
    p_company: answers.company ?? null,
    p_answers: answers,
    p_qualified: qualified,
  });
  if (error) return { status: "error", message: "We couldn't save that. Please try again." };

  // Qualification routing: unqualified applicants go to the fail branch (e.g. nurture "not yet" page).
  const target = qualified === false ? step.settings.qualify!.onFail : nextStepSlug(funnel, step);
  const base = await funnelBasePath(funnel.storefront.slug, funnel.slug);
  return { status: "success", redirectTo: target ? `${base}/${target}` : null };
}

function buildFieldSchema(fields: FormField[]) {
  const shape: Record<string, z.ZodType<string | undefined>> = {};
  for (const f of fields) {
    let s: z.ZodType<string>;
    if (f.type === "email") s = z.email("Enter a valid email").max(254);
    else if ((f.type === "radio" || f.type === "select") && f.options?.length) s = z.enum(f.options as [string, ...string[]]);
    else s = z.string().trim().max(f.type === "textarea" ? 2000 : 200);
    shape[f.name] = f.required
      ? (f.type === "email" || f.options?.length ? s : (s as z.ZodString).min(1, "Required"))
      : z.preprocess((v) => (v === "" ? undefined : v), s.optional());
  }
  return z.object(shape) as z.ZodType<Record<string, string>>;
}
