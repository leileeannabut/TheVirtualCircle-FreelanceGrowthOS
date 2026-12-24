import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  BriefcaseBusiness, CreditCard, FileSignature, LayoutDashboard, LogOut, Mail, Settings, Store, Users, Workflow,
} from "lucide-react";
import { requireWorkspace } from "@/lib/dashboard";
import { PLANS } from "@/lib/plans";
import { Badge } from "@/components/ui/badge";
import { Logo } from "@/components/brand/logo";

// Installable dashboard (PWA). Only the host app links the manifest, never the storefronts.
export const metadata: Metadata = { manifest: "/manifest.webmanifest" };

const NAV = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/storefront", label: "Storefront", icon: Store },
  { href: "/dashboard/funnels", label: "Funnels", icon: Workflow },
  { href: "/dashboard/leads", label: "Leads", icon: Users },
  { href: "/dashboard/outreach", label: "Outreach", icon: Mail },
  { href: "/dashboard/contracts", label: "Contracts", icon: FileSignature },
  { href: "/dashboard/clients", label: "Clients", icon: BriefcaseBusiness },
  { href: "/dashboard/settings", label: "Settings", icon: Settings },
  { href: "/dashboard/billing", label: "Billing", icon: CreditCard },
];

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const { workspace } = await requireWorkspace();
  return (
    <div className="tvc flex min-h-screen bg-neutral-50 text-neutral-900 print:block print:bg-white">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-neutral-200 bg-white md:flex print:hidden">
        <Link href="/dashboard" className="flex h-16 items-center border-b border-neutral-200 px-5">
          <Logo className="h-7" />
        </Link>
        <nav className="flex-1 space-y-0.5 p-3">
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href}
                  className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900">
              <Icon className="size-4" aria-hidden /> {label}
            </Link>
          ))}
        </nav>
        <div className="border-t border-neutral-200 p-4 text-sm">
          <div className="truncate font-medium">{workspace.name}</div>
          <Badge tone="violet" className="mt-1">{PLANS[workspace.plan_tier].name} plan</Badge>
          <form action="/logout" method="post" className="mt-3">
            <button type="submit" className="flex items-center gap-2 text-xs text-neutral-500 hover:text-neutral-900">
              <LogOut className="size-3.5" aria-hidden /> Sign out
            </button>
          </form>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="border-b border-neutral-200 bg-white md:hidden print:hidden">
          <div className="flex h-14 items-center justify-between px-4">
            <Link href="/dashboard"><Logo className="h-6" /></Link>
            <form action="/logout" method="post">
              <button type="submit" className="flex min-h-11 items-center gap-2 text-sm text-neutral-600">
                <LogOut className="size-4" aria-hidden /> Sign out
              </button>
            </form>
          </div>
          <nav aria-label="Main" className="flex gap-1 overflow-x-auto px-2 pb-2">
            {NAV.map(({ href, label, icon: Icon }) => (
              <Link key={href} href={href}
                    className="flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-3 text-sm text-neutral-600 hover:bg-neutral-100">
                <Icon className="size-4" aria-hidden /> {label}
              </Link>
            ))}
          </nav>
        </header>
        {children}
      </div>
    </div>
  );
}
