/**
 * Host-based router (Next.js 16 `proxy.ts`, formerly `middleware.ts`).
 *
 *   app.thevirtualcircle.com/*      → VA dashboard, auth, onboarding (session refreshed here)
 *   thevirtualcircle.com/[slug]     → public storefront (marketing pages live beside it)
 *   janedoe.com/*                   → rewritten to /[slug]/* for the storefront that owns the verified domain
 *   janedoe.com/sign/*, /portal/*   → white-label contract signing & client portal (slug passed via header)
 *   …/[slug]/f/<funnel>/<step>      → built-in funnels (janedoe.com/f/<funnel>/<step> on custom domains);
 *                                     a first-party visitor cookie is issued here for sticky A/B tests
 *
 * Webhooks, static assets and Next internals are excluded by the matcher.
 */
import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { APP_HOST, ROOT_DOMAIN, SINGLE_HOST, classifyHost } from "@/lib/hosts";

const APP_ONLY_PREFIXES = ["/dashboard", "/login", "/signup", "/auth", "/onboarding", "/logout"];
// Platform metadata files (favicon, icons, manifest): served on platform hosts, never on custom domains.
const PLATFORM_ASSETS = ["/favicon.ico", "/icon.png", "/apple-icon.png", "/manifest.webmanifest", "/opengraph-image.png"];
// Routes that exist once and are shared by every storefront host (custom domain or root).
const SHARED_PREFIXES = ["/sign", "/portal", "/api/public", "/booking"];
const VISITOR_COOKIE = "tvc_vid";

export async function proxy(req: NextRequest) {
  const { kind, host } = classifyHost(req.headers.get("host"));
  const { pathname, search } = req.nextUrl;
  const protocol = req.nextUrl.protocol; // "https:" in prod, "http:" locally

  // ── Host dashboard ───────────────────────────────────────────────────────────
  if (kind === "app") {
    if (pathname === "/") return NextResponse.redirect(new URL("/dashboard", req.url));
    if (!startsWithAny(pathname, [...APP_ONLY_PREFIXES, ...PLATFORM_ASSETS, "/api"])) {
      // A storefront slug typed on the app host → send to the public domain.
      return NextResponse.redirect(`${protocol}//${ROOT_DOMAIN}${pathname}${search}`);
    }
    return refreshSupabaseSession(req);
  }

  // ── Root marketing domain + /[slug] storefronts ─────────────────────────────
  if (kind === "root") {
    if (startsWithAny(pathname, APP_ONLY_PREFIXES)) {
      // Single-host mode (e.g. a *.workers.dev address): the dashboard lives on this same host.
      if (SINGLE_HOST && host === ROOT_DOMAIN) return refreshSupabaseSession(req);
      return NextResponse.redirect(`${protocol}//${APP_HOST}${pathname}${search}`);
    }
    const vid = /^\/[^/]+\/f\//.test(pathname) ? ensureVisitor(req) : null;
    return withVisitor(NextResponse.next({ request: { headers: req.headers } }), vid, protocol);
  }

  // ── Custom domain (Growth / Agency) ──────────────────────────────────────────
  if (startsWithAny(pathname, [...APP_ONLY_PREFIXES, ...PLATFORM_ASSETS])) {
    return new NextResponse("Not found", { status: 404 }); // zero leakage: no platform icon on a VA's domain
  }
  const slug = await resolveCustomDomain(host);
  if (!slug) {
    return new NextResponse("This domain is not connected to a published storefront.", { status: 404 });
  }

  const vid = pathname.startsWith("/f/") ? ensureVisitor(req) : null; // must run before headers are copied
  const headers = new Headers(req.headers);
  headers.set("x-storefront-slug", slug);
  headers.set("x-storefront-host", host);

  const target = req.nextUrl.clone();
  // Next generates segment asset URLs that already carry the slug (/jane-doe/icon,
  // /jane-doe/opengraph-image): keep those as-is instead of prefixing twice.
  const alreadyScoped = pathname === `/${slug}` || pathname.startsWith(`/${slug}/`);
  if (!startsWithAny(pathname, SHARED_PREFIXES) && !alreadyScoped) {
    target.pathname = pathname === "/" ? `/${slug}` : `/${slug}${pathname}`; // e.g. /f/application → /jane-doe/f/application
  }
  return withVisitor(NextResponse.rewrite(target, { request: { headers } }), vid, protocol);
}

/** Anonymous first-party visitor id for funnel A/B assignment + unique-visitor analytics. */
function ensureVisitor(req: NextRequest): string | null {
  if (req.cookies.get(VISITOR_COOKIE)) return null;
  const id = crypto.randomUUID();
  req.cookies.set(VISITOR_COOKIE, id); // visible to the page in this same request
  return id;
}
function withVisitor(res: NextResponse, id: string | null, protocol: string) {
  if (id) res.cookies.set(VISITOR_COOKIE, id, {
    httpOnly: true, sameSite: "lax", secure: protocol === "https:", path: "/", maxAge: 60 * 60 * 24 * 180,
  });
  return res;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|api/webhooks|api/cron|brand/|robots.txt|sitemap.xml|.*\\.(?:png|jpg|jpeg|gif|svg|webp|woff2?)$).*)",
  ],
};

function startsWithAny(path: string, prefixes: string[]) {
  return prefixes.some((p) => path === p || path.startsWith(`${p}/`));
}

// ─── Custom-domain → slug lookup with a small per-instance TTL cache ──────────
const domainCache = new Map<string, { slug: string | null; expires: number }>();
const POSITIVE_TTL_MS = 5 * 60_000;
const NEGATIVE_TTL_MS = 30_000;

async function resolveCustomDomain(hostname: string): Promise<string | null> {
  const hit = domainCache.get(hostname);
  if (hit && hit.expires > Date.now()) return hit.slug;

  let slug: string | null = null;
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/resolve_custom_domain`, {
      method: "POST",
      headers: {
        apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        Authorization: `Bearer ${process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_hostname: hostname }),
    });
    if (res.ok) slug = ((await res.json()) as string | null) ?? null;
  } catch {
    if (hit) return hit.slug; // serve stale on transient failure
  }

  if (domainCache.size > 5_000) domainCache.clear();
  domainCache.set(hostname, { slug, expires: Date.now() + (slug ? POSITIVE_TTL_MS : NEGATIVE_TTL_MS) });
  return slug;
}

// ─── Supabase auth cookie refresh (official @supabase/ssr pattern) ────────────
async function refreshSupabaseSession(req: NextRequest) {
  let res = NextResponse.next({ request: req });
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    // Not configured yet (first deploy before the keys are added): explain instead of crashing.
    return new NextResponse("The Virtual Circle is deployed, but Supabase is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY, then redeploy.", { status: 503 });
  }
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll: (toSet) => {
          toSet.forEach(({ name, value }) => req.cookies.set(name, value));
          res = NextResponse.next({ request: req });
          toSet.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
        },
      },
    },
  );
  const { data } = await supabase.auth.getClaims();
  const isPublicAuthRoute = startsWithAny(req.nextUrl.pathname, ["/login", "/signup", "/auth"]);
  if (!data?.claims && !isPublicAuthRoute && !req.nextUrl.pathname.startsWith("/api")) {
    const login = new URL("/login", req.url);
    login.searchParams.set("next", req.nextUrl.pathname);
    return NextResponse.redirect(login);
  }
  return res;
}
