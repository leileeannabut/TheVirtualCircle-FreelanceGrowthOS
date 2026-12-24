import type { LeadStage } from "@/lib/dashboard";

export const STAGES: { key: LeadStage; label: string }[] = [
  { key: "new", label: "New lead" },
  { key: "contacted", label: "Contacted" },
  { key: "replied", label: "Replied" },
  { key: "discovery_call", label: "Discovery call" },
  { key: "proposal_sent", label: "Proposal sent" },
  { key: "closed_won", label: "Closed won" },
  { key: "closed_lost", label: "Closed lost" },
];
export const stageLabel = (k: string) => STAGES.find((s) => s.key === k)?.label ?? k;
export const SOURCES: Record<string, string> = { manual: "Added by hand", import: "Imported", inbound_booking: "Booked a call", funnel: "Funnel", engine: "Imported" };
export const leadName = (l: { first_name: string | null; last_name: string | null; email?: string | null }) =>
  [l.first_name, l.last_name].filter(Boolean).join(" ") || l.email || "No name";
