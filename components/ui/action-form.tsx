"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import type { ActionState } from "@/lib/actions";
import { Button, type ButtonProps } from "@/components/ui/button";

/** A form that says what happened. What was typed stays when something is wrong. */
export function ActionForm({ action, children, submit, confirm, clear, className, mailto, disabled, ...button }: {
  action: (prev: ActionState, form: FormData) => Promise<ActionState>; children?: ReactNode; submit: ReactNode;
  confirm?: string; clear?: boolean; className?: string; mailto?: { to: string; subject: string; body: string }; disabled?: boolean;
} & Pick<ButtonProps, "variant" | "size">) {
  const [state, run, busy] = useActionState(action, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.ok && clear) form.current?.reset(); }, [state, clear]);
  return (
    <form ref={form} className={className ?? "space-y-4"} onSubmit={(e) => {
      e.preventDefault();
      if (confirm && !window.confirm(confirm)) return;
      const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
      startTransition(() => run(data));
    }}>
      {children}
      <Button type="submit" disabled={busy || disabled} {...button}>{busy ? "One moment…" : submit}</Button>
      <div aria-live="polite" className="contents">
        {state.error && <p className="text-sm font-medium text-red-700">{state.error}</p>}
        {state.ok && <p className="text-sm font-medium text-emerald-700">{state.ok}</p>}
        {state.link && <PrivateLink link={state.link} mailto={mailto} />}
      </div>
    </form>
  );
}

function PrivateLink({ link, mailto }: { link: string; mailto?: { to: string; subject: string; body: string } }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2 rounded-lg border border-brand-200 bg-brand-50 p-3 text-sm">
      <p>Copy this private link now. It is shown only once, and anyone who has it can open the page.</p>
      <input readOnly aria-label="Private link" value={link} onFocus={(e) => e.target.select()} className="w-full rounded border border-neutral-300 bg-white px-2 py-2 text-xs" />
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={async () => { await navigator.clipboard.writeText(link); setCopied(true); }}>{copied ? "Copied" : "Copy link"}</Button>
        {mailto && (
          <a className="inline-flex h-8 items-center rounded-full border border-neutral-300 bg-white px-3 font-medium"
             href={`mailto:${mailto.to}?subject=${encodeURIComponent(mailto.subject)}&body=${encodeURIComponent(mailto.body.replace("{{link}}", link))}`}>Write the email</a>
        )}
      </div>
    </div>
  );
}

export function PrintButton() {
  return <Button type="button" variant="outline" className="print:hidden" onClick={() => window.print()}>Print or save as PDF</Button>;
}
