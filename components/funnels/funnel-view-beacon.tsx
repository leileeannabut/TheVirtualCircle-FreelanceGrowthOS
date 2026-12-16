"use client";

import { useEffect } from "react";

/** Records one unique view per visitor per step (deduped in SQL). */
export function FunnelViewBeacon({ stepId, variantId }: { stepId: string; variantId: string }) {
  useEffect(() => {
    const utm = new URLSearchParams(window.location.search).get("utm_source");
    const body = JSON.stringify({ stepId, variantId, utmSource: utm });
    if (!navigator.sendBeacon?.("/api/public/funnel-events", new Blob([body], { type: "application/json" }))) {
      void fetch("/api/public/funnel-events", { method: "POST", body, keepalive: true, headers: { "Content-Type": "application/json" } });
    }
  }, [stepId, variantId]);
  return null;
}
