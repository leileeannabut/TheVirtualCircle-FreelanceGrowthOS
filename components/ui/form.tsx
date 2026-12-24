import type { ReactNode } from "react";

export const input = "w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base focus:border-brand-600 focus:outline-none sm:text-sm";

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <div className={`space-y-1 ${className ?? ""}`}>
      <label className="block space-y-1"><span className="block text-sm font-medium">{label}</span>{children}</label>
      {hint && <p className="text-xs text-neutral-600">{hint}</p>}
    </div>
  );
}

export function PageHeader({ title, hint, children, back }: { title: ReactNode; hint?: ReactNode; children?: ReactNode; back?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 print:hidden">
      <div className="min-w-0">
        {back && <div className="mb-1 text-sm text-neutral-500">{back}</div>}
        <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight">{title}</h1>
        {hint && <p className="mt-1 text-sm text-neutral-600">{hint}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}

export function Panel({ title, hint, children, className }: { title?: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-neutral-200 bg-white p-5 shadow-sm ${className ?? ""}`}>
      {title && <h2 className="font-semibold">{title}</h2>}
      {hint && <p className="mt-1 text-sm text-neutral-600">{hint}</p>}
      <div className={title || hint ? "mt-4" : ""}>{children}</div>
    </section>
  );
}
