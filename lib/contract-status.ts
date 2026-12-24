export const CONTRACT_STATUS: Record<string, { label: string; tone: "neutral" | "blue" | "amber" | "green" | "violet" | "red" }> = {
  draft: { label: "Draft", tone: "neutral" }, sent: { label: "Sent", tone: "blue" }, viewed: { label: "Opened", tone: "violet" },
  partially_signed: { label: "Awaiting signature", tone: "amber" }, signed: { label: "Signed", tone: "green" },
  declined: { label: "Declined", tone: "red" }, voided: { label: "Cancelled", tone: "neutral" }, expired: { label: "Expired", tone: "amber" },
};
export const contractStatus = (c: { status: string; expires_at?: string | null }) =>
  CONTRACT_STATUS[["sent", "viewed"].includes(c.status) && c.expires_at && new Date(c.expires_at) < new Date() ? "expired" : c.status] ?? CONTRACT_STATUS.draft!;
