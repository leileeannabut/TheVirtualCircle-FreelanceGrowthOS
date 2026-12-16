import type { ReactNode } from "react";

export function SectionShell({ id, eyebrow, heading, children }: {
  id: string; eyebrow?: string; heading: string; children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-16 py-16 sm:py-20">
      <div className="mx-auto max-w-6xl px-6">
        {eyebrow && <p className="text-sm font-semibold uppercase tracking-widest text-[var(--accent-text)]">{eyebrow}</p>}
        <h2 className="mt-2 text-3xl font-bold tracking-tight [font-family:var(--font-heading)]">{heading}</h2>
        <div className="mt-10">{children}</div>
      </div>
    </section>
  );
}
