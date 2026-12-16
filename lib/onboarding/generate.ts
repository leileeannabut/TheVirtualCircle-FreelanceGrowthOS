import "server-only";
import { aiConfigured, AiUnavailableError, generateJson } from "@/lib/ai/router";
import {
  COMPANY_SIZES, generatedProfileSchema, NICHES, type GeneratedProfile, type OnboardingAnswers,
} from "./questions";

const SYSTEM = `You are a conversion copywriter for freelance virtual assistants.
Write warm, specific, benefit-led copy in plain English for the VA's public portfolio page.
Rules: no hype words ("revolutionary", "unleash", "game-changer"), no emojis, no invented credentials,
client names, certifications or statistics beyond what the VA provided. Second person ("you") for clients.`;

export async function generateOnboardingProfile(a: OnboardingAnswers, ctx: { workspaceId: string; userId: string }): Promise<{
  profile: GeneratedProfile; source: "ai" | "template";
}> {
  if (aiConfigured()) {
    try {
      const profile = await generateJson({
        kind: "onboarding_profile", tier: "fast", system: SYSTEM, prompt: buildPrompt(a), schema: generatedProfileSchema,
        workspaceId: ctx.workspaceId, userId: ctx.userId, countsTowardQuota: false, // onboarding is free
      });
      return { profile: normalisePackages(profile, a), source: "ai" };
    } catch (e) {
      if (!(e instanceof AiUnavailableError)) throw e;
      console.warn("[onboarding] AI unavailable, using template:", e.message);
    }
  }
  return { profile: templateProfile(a), source: "template" };
}

function nicheLabel(a: OnboardingAnswers) {
  return a.niche === "other" && a.nicheOther ? a.nicheOther : NICHES.find((n) => n.value === a.niche)?.label ?? "Virtual assistance";
}

function buildPrompt(a: OnboardingAnswers) {
  const size = COMPANY_SIZES.find((c) => c.value === a.companySize)?.label;
  return `VA details:
- Name: ${a.displayName}
- Specialty: ${nicheLabel(a)}
- Top skills: ${a.skills.join(", ")}
- Tools: ${a.tools.join(", ") || "not specified"}
- Hourly rate: $${a.hourlyRate}; monthly retainers from $${a.retainerFrom}
- Ideal clients: ${a.industries.join(", ")} (${size})
- Experience: ${a.yearsExperience} years
- Standout result: ${a.standoutResult || "none given — do not invent one"}

Return JSON with:
- headline: ≤ 90 chars, who they help + outcome (e.g. "Executive VA for real-estate teams who want their evenings back")
- value_proposition: 1–2 sentences, ≤ 240 chars
- bio: 2 short paragraphs, first person, ≤ 900 chars
- seo_description: ≤ 155 chars
- packages: exactly 3 productized packages, cheapest first, the middle one is_featured=true.
  Use billing "monthly_retainer" with hours_per_month (e.g. 10/20/40). price_cents must be consistent with the
  rates above (the first package ≥ retainer minimum; roughly hours × hourly rate with a small bundle discount).
  3–5 concrete features each.
- outreach: a cold email to a prospect in their target industry. subject ≤ 60 chars. body uses the placeholders
  {{first_name}}, {{company}}, {{icebreaker}} and {{storefront_url}} exactly once each, 90–150 words, one soft CTA.
  follow_up_body: 40–80 words, friendly bump, references {{storefront_url}}.`;
}

/** Guardrail: never let the model publish prices below the VA's own minimum. */
function normalisePackages(p: GeneratedProfile, a: OnboardingAnswers): GeneratedProfile {
  const min = a.retainerFrom * 100;
  const packages = [...p.packages]
    .map((x) => ({ ...x, price_cents: Math.max(x.price_cents, x.billing === "monthly_retainer" ? min : x.price_cents) }))
    .sort((x, y) => x.price_cents - y.price_cents)
    .map((x, i) => ({ ...x, is_featured: i === 1 }));
  return { ...p, packages };
}

/** Deterministic copy when no AI key is configured (local dev, outages). Every field is editable later. */
const ROLE: Record<string, string> = {
  executive: "Executive assistant", real_estate: "Real estate virtual assistant", ecommerce: "E-commerce operations assistant",
  social_media: "Social media assistant", bookkeeping: "Bookkeeping assistant", customer_support: "Customer support specialist",
  online_business: "Online business manager",
};
const AUDIENCE: Record<string, string> = { solo: "solo founders", small: "small teams", mid: "growing teams", large: "busy leaders" };
const EXTRA_FEATURES = ["Weekly check-in", "Shared task board", "End-of-week summary", "Documented processes"];

export function templateProfile(a: OnboardingAnswers): GeneratedProfile {
  const niche = nicheLabel(a);
  const industry = a.industries[0] ?? "growing businesses";
  const role = ROLE[a.niche] ?? (a.nicheOther ? `${a.nicheOther} assistant` : "Virtual assistant");
  const audience = AUDIENCE[a.companySize] ?? "busy teams";
  // Don't repeat the industry when the role already names it ("Real estate VA for … in real estate").
  const roleCoversIndustry = role.toLowerCase().includes(industry.toLowerCase().split(" ")[0]!);
  const headline = roleCoversIndustry ? `${role} for ${audience}` : `${role} for ${audience} in ${industry.toLowerCase()}`;
  const features = (lead: string[], n: number) => [...new Set([...lead, ...a.skills, ...EXTRA_FEATURES])].slice(0, n);
  const first = a.displayName.split(" ")[0] ?? a.displayName;
  const tiers = [10, 20, 40].map((h, i) => {
    const raw = h * a.hourlyRate * (1 - [0, 0.05, 0.1][i]!);
    return Math.max(Math.round(raw / 25) * 25, i === 0 ? a.retainerFrom : 0) * 100;
  });
  const skills = a.skills.slice(0, 3);
  return {
    headline: headline.slice(0, 90),
    value_proposition: `I take ${skills.join(", ").toLowerCase()} off your plate so you can focus on the work only you can do.`.slice(0, 240),
    bio: `Hi, I'm ${first}. I've spent ${a.yearsExperience} year${a.yearsExperience === 1 ? "" : "s"} supporting busy owners in ${a.industries.join(", ").toLowerCase()} with ${a.skills.slice(0, 4).join(", ").toLowerCase()}.${a.standoutResult ? ` ${a.standoutResult}.` : ""}\n\nI work on simple monthly retainers, document everything as I go, and keep you updated without adding to your inbox. If you're ready to delegate, book a free discovery call and we'll map out what to hand off first.`.slice(0, 900),
    seo_description: `${a.displayName} — ${niche.toLowerCase()} for ${industry.toLowerCase()}. Monthly retainers from $${a.retainerFrom}. Book a free discovery call.`.slice(0, 160),
    packages: [
      { name: "Essentials", description: "Consistent support for the tasks that pile up every week.", billing: "monthly_retainer", hours_per_month: 10, price_cents: tiers[0]!, features: features([], 4), is_featured: false },
      { name: "Growth", description: "A dependable right hand for day-to-day operations.", billing: "monthly_retainer", hours_per_month: 20, price_cents: tiers[1]!, features: [...features([], 3), "Same-day response on weekdays", "SOPs for every recurring task"], is_featured: true },
      { name: "Partner", description: "Embedded support across your business, with priority turnaround.", billing: "monthly_retainer", hours_per_month: 40, price_cents: tiers[2]!, features: ["Everything in Growth", "Priority turnaround", "Monthly strategy review", "Tool & workflow setup"], is_featured: false },
    ],
    outreach: {
      subject: "Quick idea for {{company}}",
      body: `Hi {{first_name}},\n\n{{icebreaker}}\n\nI'm ${first}, a virtual assistant who works with ${industry.toLowerCase()} teams on ${skills.join(", ").toLowerCase()}. Most of my clients get back 10+ hours a week within the first month, without the cost of a full-time hire.\n\nIf that sounds useful for {{company}}, my packages and a short intro are here: {{storefront_url}}\n\nWould a quick 20-minute call next week be worth it?\n\n${first}`,
      follow_up_body: `Hi {{first_name}}, just floating this back up in case it got buried. If delegating some of the day-to-day at {{company}} is on your list this quarter, you can see how I work here: {{storefront_url}}\n\n${first}`,
    },
  };
}
