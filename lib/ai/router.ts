import "server-only";
import type { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * Cost-aware LLM router over any OpenAI-compatible Chat Completions endpoint
 * (OpenAI, Gemini's OpenAI-compatible API, Groq, OpenRouter, a self-hosted gateway…).
 *
 *   AI_BASE_URL          default https://api.openai.com/v1
 *                        Gemini: https://generativelanguage.googleapis.com/v1beta/openai
 *   AI_API_KEY           provider key (server-only)
 *   AI_MODEL_FAST        cheap model for copy, icebreakers, ICP checks   (default gpt-4o-mini)
 *   AI_MODEL_QUALITY     stronger model for contracts / SOWs             (default = fast)
 *   AI_PRICE_IN_PER_MTOK / AI_PRICE_OUT_PER_MTOK   USD per 1M tokens, for margin tracking
 *
 * Every call is logged to `ai_generations` with tokens + cost so per-tenant gross margin is visible.
 */
export type AiTier = "fast" | "quality";
export type AiKind = "onboarding_profile" | "profile_copy" | "service_package" | "outreach_template" | "icebreaker" | "icp_check" | "sow" | "contract";

export class AiUnavailableError extends Error {}

export function aiConfigured() {
  return Boolean(process.env.AI_API_KEY);
}

interface GenerateArgs<T> {
  kind: AiKind;
  tier?: AiTier;
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  workspaceId: string;
  userId?: string;
  countsTowardQuota: boolean;
  temperature?: number;
}

export async function generateJson<T>(args: GenerateArgs<T>): Promise<T> {
  if (!aiConfigured()) throw new AiUnavailableError("AI_API_KEY is not set");
  const model = args.tier === "quality"
    ? process.env.AI_MODEL_QUALITY ?? process.env.AI_MODEL_FAST ?? "gpt-4o-mini"
    : process.env.AI_MODEL_FAST ?? "gpt-4o-mini";
  const base = (process.env.AI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/$/, "");

  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.AI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: args.temperature ?? 0.7,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: `${args.system}\n\nRespond with a single JSON object only.` },
          { role: "user", content: attempt === 0 ? args.prompt : `${args.prompt}\n\nYour previous answer was invalid (${lastError}). Return valid JSON matching the requested shape exactly.` },
        ],
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) throw new AiUnavailableError(`AI provider returned ${res.status}`);
    const body = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    await logGeneration(args, model, body.usage);

    try {
      const parsed = args.schema.safeParse(JSON.parse(body.choices?.[0]?.message?.content ?? ""));
      if (parsed.success) return parsed.data;
      lastError = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    } catch {
      lastError = "not JSON";
    }
  }
  throw new AiUnavailableError(`AI output failed validation: ${lastError}`);
}

async function logGeneration(args: GenerateArgs<unknown>, model: string, usage?: { prompt_tokens?: number; completion_tokens?: number }) {
  const inTok = usage?.prompt_tokens ?? 0;
  const outTok = usage?.completion_tokens ?? 0;
  const costMicros = Math.round(
    inTok * Number(process.env.AI_PRICE_IN_PER_MTOK ?? 0) + outTok * Number(process.env.AI_PRICE_OUT_PER_MTOK ?? 0),
  ); // USD per 1M tokens × tokens = micro-USD
  await createSupabaseAdminClient().from("ai_generations").insert({
    workspace_id: args.workspaceId, user_id: args.userId ?? null, kind: args.kind, model,
    input_tokens: inTok, output_tokens: outTok, cost_micros: costMicros, counts_toward_quota: args.countsTowardQuota,
  });
}
