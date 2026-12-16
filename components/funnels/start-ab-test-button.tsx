"use client";

import { useState, useTransition } from "react";
import { FlaskConical, Loader2 } from "lucide-react";
import { startAbTest } from "@/app/dashboard/funnels/actions";

export function StartAbTestButton({ stepId, funnelId }: { stepId: string; funnelId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="text-right">
      <button type="button" disabled={pending}
              onClick={() => start(async () => { const r = await startAbTest(stepId, funnelId); setError(r.ok ? null : r.message); })}
              className="inline-flex items-center gap-1 text-xs text-neutral-500 hover:text-neutral-900">
        {pending ? <Loader2 className="size-3.5 animate-spin" /> : <FlaskConical className="size-3.5" aria-hidden />} A/B test
      </button>
      {error && <span role="alert" className="block max-w-40 text-xs text-amber-700">{error}</span>}
    </span>
  );
}
