import { z } from "zod";

/** The 7 onboarding questions. Shared by the wizard UI, the server action and the generator. */
export const NICHES = [
  { value: "executive", label: "Executive & admin support" },
  { value: "real_estate", label: "Real estate" },
  { value: "ecommerce", label: "E-commerce operations" },
  { value: "social_media", label: "Social media & content" },
  { value: "bookkeeping", label: "Bookkeeping & finance admin" },
  { value: "customer_support", label: "Customer support" },
  { value: "online_business", label: "Ops for coaches & course creators" },
  { value: "other", label: "Something else" },
] as const;

export const SKILLS = [
  "Inbox management", "Calendar & scheduling", "Travel planning", "Client onboarding", "CRM updates",
  "Social media scheduling", "Content repurposing", "Graphic design", "Bookkeeping", "Invoicing & collections",
  "Customer support", "Order management", "Listing management", "Transaction coordination", "Research",
  "SOP writing", "Project management", "Email marketing", "Data entry", "Podcast & video editing",
] as const;

export const INDUSTRIES = [
  "Real estate", "E-commerce", "SaaS & tech", "Coaching & consulting", "Agencies", "Healthcare & wellness",
  "Legal", "Finance & insurance", "Creators & influencers", "Local services",
] as const;

export const COMPANY_SIZES = [
  { value: "solo", label: "Solo founders" },
  { value: "small", label: "2–10 people" },
  { value: "mid", label: "11–50 people" },
  { value: "large", label: "50+ people" },
] as const;

export const onboardingAnswersSchema = z.object({
  displayName: z.string().trim().min(2, "Enter your name").max(80),
  niche: z.enum(NICHES.map((n) => n.value) as [string, ...string[]]),
  nicheOther: z.string().trim().max(80).optional().default(""),
  skills: z.array(z.string().trim().min(1).max(60)).min(1, "Pick at least one skill").max(8),
  tools: z.array(z.string().regex(/^[a-z0-9-]{2,40}$/)).max(15),
  hourlyRate: z.coerce.number().int().min(5).max(500),
  retainerFrom: z.coerce.number().int().min(50).max(20000),
  industries: z.array(z.string().max(60)).min(1, "Pick at least one industry").max(5),
  companySize: z.enum(COMPANY_SIZES.map((c) => c.value) as [string, ...string[]]),
  yearsExperience: z.coerce.number().int().min(0).max(50),
  standoutResult: z.string().trim().max(200).optional().default(""),
  location: z.string().trim().max(80).optional().default(""),
  timezone: z.string().max(64),
});
export type OnboardingAnswers = z.infer<typeof onboardingAnswersSchema>;

/** What the generator must return (validated before anything is written). */
export const generatedProfileSchema = z.object({
  headline: z.string().min(10).max(90),
  value_proposition: z.string().min(20).max(240),
  bio: z.string().min(80).max(900),
  seo_description: z.string().min(40).max(160),
  packages: z.array(z.object({
    name: z.string().min(3).max(60),
    description: z.string().max(240),
    billing: z.enum(["hourly", "monthly_retainer", "one_time"]),
    hours_per_month: z.number().min(1).max(200).nullable(),
    price_cents: z.number().int().min(1000).max(5_000_000),
    features: z.array(z.string().min(2).max(80)).min(3).max(5),
    is_featured: z.boolean(),
  })).length(3),
  outreach: z.object({
    subject: z.string().min(5).max(80),
    body: z.string().min(80).max(1200),
    follow_up_body: z.string().min(40).max(700),
  }),
});
export type GeneratedProfile = z.infer<typeof generatedProfileSchema>;
