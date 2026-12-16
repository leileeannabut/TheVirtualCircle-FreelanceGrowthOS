import type { BlockDraft } from "./blocks";

/**
 * Starter funnels a VA can launch in one click. `{{va_name}}` / `{{va_first_name}}`
 * are filled in at creation time; everything else is editable in the designer.
 * (Phase 2: the AI copy assistant rewrites these for the VA's niche + ICP.)
 */
export interface FunnelTemplate {
  key: string;
  name: string;
  goal: "book_call" | "lead_magnet" | "application" | "paid_offer";
  summary: string;
  bestFor: string;
  steps: { kind: "landing" | "optin" | "lead_magnet" | "application" | "booking" | "checkout" | "thank_you";
           slug: string; name: string; settings?: Record<string, unknown>; blocks: BlockDraft[] }[];
}

const nameEmail = [
  { name: "name", label: "First name", type: "text", required: true },
  { name: "email", label: "Best email", type: "email", required: true },
] as const;

export const FUNNEL_TEMPLATES: FunnelTemplate[] = [
  {
    key: "discovery-call",
    name: "Free discovery call",
    goal: "book_call",
    summary: "Landing page → scheduler → confirmation",
    bestFor: "Cold outreach and social traffic. Link outreach emails here.",
    steps: [
      { kind: "landing", slug: "start", name: "Landing", blocks: [
        { type: "eyebrow", text: "For founders drowning in admin" },
        { type: "headline", text: "Get 10+ hours back every week — without hiring full-time", size: "xl" },
        { type: "text", text: "I'm {{va_name}}. I take inbox, calendar, client follow-ups and ops off your plate so you can focus on revenue." },
        { type: "bullets", items: ["Inbox at zero, daily", "Calendar & travel handled", "SOPs written as I go — you keep them"] },
        { type: "testimonial", quote: "Within two weeks I stopped working weekends.", author: "Happy client", role: "Founder" },
        { type: "cta", label: "See available times", action: "next" },
      ] },
      { kind: "booking", slug: "book", name: "Book a call", blocks: [
        { type: "headline", text: "Pick a time for your free 30-minute call", size: "lg" },
        { type: "text", text: "We'll map what to delegate first. No pressure, no pitch deck." },
        { type: "booking", label: "Choose a time" },
      ] },
      { kind: "thank_you", slug: "booked", name: "Confirmed", blocks: [
        { type: "headline", text: "You're booked! 🎉", size: "lg" },
        { type: "text", text: "Check your inbox for the calendar invite. Before we talk, jot down the 5 tasks you'd most love to never do again." },
      ] },
    ],
  },
  {
    key: "lead-magnet",
    name: "Lead magnet → nurture",
    goal: "lead_magnet",
    summary: "Free guide opt-in → instant download → auto-enrol in nurture sequence",
    bestFor: "Warm audiences who aren't ready to book yet. Grows your list on autopilot.",
    steps: [
      { kind: "optin", slug: "guide", name: "Opt-in", settings: { next: "download" }, blocks: [
        { type: "eyebrow", text: "Free checklist" },
        { type: "headline", text: "The 50 tasks every founder should delegate first", size: "xl" },
        { type: "bullets", items: ["Sorted by hours saved per week", "Copy-paste handoff notes for each task", "Takes 10 minutes to use"] },
        { type: "form", fields: [...nameEmail], submitLabel: "Send me the checklist",
          consentText: "I'll email you the checklist plus a few practical delegation tips. Unsubscribe anytime." },
      ] },
      { kind: "lead_magnet", slug: "download", name: "Download", blocks: [
        { type: "headline", text: "Here's your checklist", size: "lg" },
        { type: "lead_magnet_download", label: "Download the checklist" },
        { type: "text", text: "Want help handing these off? {{va_first_name}} has a few discovery-call slots open this week." },
        { type: "cta", label: "Book a free call", action: "booking" },
      ] },
    ],
  },
  {
    key: "application",
    name: "Application (high-ticket retainer)",
    goal: "application",
    summary: "Video pitch → qualifying application → qualified leads book, others go to nurture",
    bestFor: "Premium retainers. Keeps your calendar free of poor-fit calls.",
    steps: [
      { kind: "landing", slug: "start", name: "Video pitch", blocks: [
        { type: "headline", text: "A dedicated executive assistant for 7-figure founders", size: "xl" },
        { type: "video", url: "" },   // VA pastes their YouTube / Vimeo / Loom link
        { type: "text", text: "I work with a small number of clients on monthly retainers. Apply below — it takes 2 minutes." },
        { type: "cta", label: "Apply to work together", action: "next" },
      ] },
      { kind: "application", slug: "apply", name: "Application",
        settings: { next: "book", qualify: { rules: [{ field: "budget", anyOf: ["$1,500–$3,000", "$3,000+"] }], onFail: "not-yet" } },
        blocks: [
          { type: "headline", text: "Tell me about your business", size: "lg" },
          { type: "form", submitLabel: "Submit application", fields: [
            ...nameEmail,
            { name: "company", label: "Company", type: "text", required: true },
            { name: "hours", label: "Hours of help per month", type: "radio", required: true, options: ["10–20", "20–40", "40+"] },
            { name: "budget", label: "Monthly budget for support", type: "radio", required: true,
              options: ["Under $750", "$750–$1,500", "$1,500–$3,000", "$3,000+"] },
            { name: "delegate", label: "What would you hand off first?", type: "textarea", required: false },
          ] },
        ] },
      { kind: "booking", slug: "book", name: "Book (qualified)", settings: { next: "booked" }, blocks: [
        { type: "headline", text: "Great fit — let's talk", size: "lg" },
        { type: "booking", label: "Choose a time" },
      ] },
      { kind: "thank_you", slug: "booked", name: "Confirmed", blocks: [
        { type: "headline", text: "You're booked. Talk soon!", size: "lg" },
      ] },
      { kind: "thank_you", slug: "not-yet", name: "Not a fit yet", blocks: [
        { type: "headline", text: "Thanks for applying!", size: "lg" },
        { type: "text", text: "Based on your answers my retainers may not be the right fit just yet — I'll send you some resources that help in the meantime." },
      ] },
    ],
  },
  {
    key: "productized-offer",
    name: "Productized offer",
    goal: "paid_offer",
    summary: "Sales page → package checkout (deposit) → onboarding",
    bestFor: "Fixed-scope packages clients can buy without a call.",
    steps: [
      { kind: "landing", slug: "offer", name: "Sales page", blocks: [
        { type: "headline", text: "Inbox & calendar, fully handled — starting this week", size: "xl" },
        { type: "bullets", items: ["20 hours/month", "Daily inbox triage", "Weekly priorities report"] },
        { type: "package_offer", packageId: null, label: "Reserve your spot" },
      ] },
      { kind: "checkout", slug: "checkout", name: "Checkout", blocks: [
        { type: "headline", text: "Secure your start date", size: "lg" },
        { type: "package_offer", packageId: null, label: "Pay deposit" },
      ] },
      { kind: "thank_you", slug: "welcome", name: "Onboarding", blocks: [
        { type: "headline", text: "Welcome aboard!", size: "lg" },
        { type: "text", text: "Check your email for your contract and onboarding questionnaire." },
      ] },
    ],
  },
];

export function getTemplate(key: string) {
  return FUNNEL_TEMPLATES.find((t) => t.key === key) ?? null;
}
