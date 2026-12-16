"use client";

import { useEffect } from "react";

/** Fires once per page load. ?t=<tracking_token> attributes the visit to an outreach lead. */
export function ViewBeacon({ storefrontId }: { storefrontId: string }) {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const body = JSON.stringify({
      storefrontId,
      t: params.get("t"),
      path: window.location.pathname,
      referrer: document.referrer || null,
      utmSource: params.get("utm_source"),
      utmCampaign: params.get("utm_campaign"),
    });
    const blob = new Blob([body], { type: "application/json" });
    if (!navigator.sendBeacon?.("/api/public/views", blob)) {
      void fetch("/api/public/views", { method: "POST", body, keepalive: true, headers: { "Content-Type": "application/json" } });
    }
  }, [storefrontId]);
  return null;
}
