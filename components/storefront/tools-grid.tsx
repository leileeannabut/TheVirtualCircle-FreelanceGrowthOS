import Image from "next/image";
import type { PublicStorefront } from "@/lib/storefront";
import { storagePublicUrl } from "@/lib/utils";
import { SectionShell } from "./section-shell";

export function ToolsGrid({ tools, heading }: { tools: PublicStorefront["tools"]; heading: string | null }) {
  return (
    <SectionShell id="tools" eyebrow="Tools & tech stack" heading={heading ?? "Fluent in the tools you already use"}>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {tools.map((t) => {
          const icon = storagePublicUrl(t.icon_path);
          return (
            <li key={t.slug} className="flex items-center gap-3 rounded-xl border border-neutral-200 px-4 py-3">
              {icon ? (
                <Image src={icon} alt="" width={24} height={24} className="size-6 object-contain" />
              ) : (
                <span aria-hidden className="grid size-6 place-items-center rounded bg-[var(--accent)] text-xs font-bold text-[var(--accent-fg)]">
                  {t.name[0]}
                </span>
              )}
              <span className="text-sm font-medium">{t.name}</span>
            </li>
          );
        })}
      </ul>
    </SectionShell>
  );
}
