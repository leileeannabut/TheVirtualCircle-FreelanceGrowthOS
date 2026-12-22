/**
 * Checks "Sign in with The Virtual Circle" (lib/portal-login.ts) on the built app, with a stand-in Supabase.
 *
 *   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:9950 NEXT_PUBLIC_SUPABASE_ANON_KEY=anon \
 *   NEXT_PUBLIC_ROOT_DOMAIN=localhost:3055 NEXT_PUBLIC_APP_HOST=localhost:3055 npx next build
 *   node --no-warnings scripts/test-portal-login.mjs [path to the LMS repository]
 *
 * With the LMS path, the Portal's own code makes and checks the tickets; without it, a small stand-in does.
 */
import http from "node:http";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

let failed = 0;
const ok = (cond, what) => { console.log((cond ? "PASS " : "FAIL ") + what); if (!cond) failed++; };
const serve = (port, fn) => new Promise((done) => { const s = http.createServer(async (q, r) => { let b = ""; for await (const c of q) b += c;
  try { const [status, data] = await fn(q, b); r.writeHead(status, { "content-type": "application/json" }); r.end(JSON.stringify(data)); } catch (e) { console.error("stand-in", q.method, q.url, e); r.writeHead(500); r.end("{}"); } }); s.listen(port, "127.0.0.1", () => done(s)); });

/* ---------- the Portal ---------- */
const people = { maria: { id: "7", first: "Maria", last: "Santos", type: "Trainee" }, bea: { id: "9", first: "Bea", last: "Cruz", type: "Trainee" } };
let portal, portalDown = false;
if (process.argv[2]) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "portal-"));
  fs.cpSync(path.join(process.argv[2], "functions"), path.join(tmp, "functions"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "package.json"), '{"type":"module"}');
  const load = (p) => import(pathToFileURL(path.join(tmp, "functions", p)).href);
  const [u, launch, verify] = [await load("_utils.js"), await load("api/launch.js"), await load("api/verify-ticket.js")];
  const sql = new DatabaseSync(":memory:"); sql.exec(fs.readFileSync(path.join(process.argv[2], "schema.sql"), "utf8"));
  for (const [n, p] of Object.entries(people)) {
    sql.prepare("insert into users (id, username, first_name, last_name, status, user_type, batch_id) values (?,?,?,?,'Approved',?,'B1')").run(p.id, n, p.first, p.last, p.type);
    sql.prepare("insert into heartbeats (username, user_type, batch_id, last_seen) values (?,?,'B1',datetime('now'))").run(n, p.type);
  }
  const db = { prepare: (q) => { let a = []; const o = { bind: (...x) => { a = x; return o; }, first: async () => sql.prepare(q).get(...a) || null, all: async () => ({ results: sql.prepare(q).all(...a) }), run: async () => ({ meta: { changes: Number(sql.prepare(q).run(...a).changes) } }) }; return o; } };
  const env = { DB: db, TRAINING_DB: db, SESSION_SECRET: "test", PORTAL_SSO_SECRET: "sso", COURSE_DOMAIN: "x.workers.dev", GROWTH_OS_URL: "https://growth.example" };
  portal = { ticket: async (n, url) => { const t = await u.createSessionToken({ username: n, userType: people[n].type, fullName: n, batchId: "B1" }, env.SESSION_SECRET);
    return ((await launch.onRequestGet({ request: new Request(url, { headers: { cookie: "tvc_session=" + t } }), env })).headers.get("location") || "").replace("https://growth.example", APP); },
    verify: async (body) => { const r = await verify.onRequestPost({ request: new Request("https://x/api/verify-ticket", { method: "POST", body }), env }); return [r.status, await r.json()]; } };
} else {
  portal = { ticket: async (n, url) => { const q = new URL(url).searchParams; return `http://localhost:3055/auth/portal/callback?ticket=${n}.${Math.random().toString(36).slice(2)}.${q.get("tool")}&state=${q.get("state")}`; },
    verify: async (body) => { const { ticket, site } = JSON.parse(body), [n, , tool] = String(ticket).split("."), p = people[n], good = p && tool === site; return [good ? 200 : 401, good ? { ok: true, uid: p.id, name: `${p.first} ${p.last}` } : { ok: false, code: "audience" }]; } };
}

/* ---------- Supabase ---------- */
const users = { u1: { id: "11111111-1111-4111-8111-111111111111", email: "maria@example.com" }, u2: { id: "22222222-2222-4222-8222-222222222222", email: "other@example.com" } };
const tables = { portal_links: [], portal_pending: [], portal_tickets: [] };
const keys = { portal_links: ["portal_uid", "user_id"], portal_pending: ["token_hash"], portal_tickets: ["ticket_hash"] };
const once = new Map(), b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
let anonTouched = false, emails = 0;
const full = (u) => ({ ...u, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" });
const session = (u) => { const exp = Math.floor(Date.now() / 1000) + 3600; return { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: u.id, email: u.email, exp, role: "authenticated" })}.c2ln`, token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: "r" + u.id, user: full(u) }; };
const byToken = (q) => { try { const c = JSON.parse(Buffer.from(q.headers.authorization.split(".")[1], "base64url")); return Object.values(users).find((u) => u.id === c.sub); } catch { return null; } };
const supabase = await serve(9950, async (q, body) => {
  const url = new URL(q.url, "http://x"), p = url.pathname, admin = q.headers.authorization === "Bearer svc";
  if (p === "/auth/v1/user") { const u = byToken(q); return u ? [200, full(u)] : [401, { msg: "no" }]; }
  if (p.startsWith("/auth/v1/admin/users/")) { const u = Object.values(users).find((x) => p.endsWith(x.id)); return admin && u ? [200, full(u)] : [404, {}]; }
  if (p === "/auth/v1/admin/generate_link") { if (!admin) return [401, {}]; const u = Object.values(users).find((x) => x.email === JSON.parse(body).email), t = "hash" + Math.random(); once.set(t, u); return [200, { ...full(u), action_link: "x", email_otp: "1", hashed_token: t, redirect_to: "", verification_type: "magiclink" }]; }
  if (p === "/auth/v1/verify") { const t = JSON.parse(body).token_hash, u = once.get(t); once.delete(t); return u ? [200, session(u)] : [403, { msg: "expired" }]; }
  if (p === "/auth/v1/otp") { emails++; return [200, {}]; }
  const table = p.replace("/rest/v1/", ""), rows = tables[table];
  if (!rows) return [200, p.includes("/rpc/") ? null : []];
  if (!admin) { anonTouched = true; return [403, { code: "42501", message: "permission denied" }]; }
  const hit = rows.filter((r) => [...url.searchParams].every(([k, v]) => { const m = v.match(/^(eq|gt|lt)\.(.*)$/); return !m || (m[1] === "eq" ? String(r[k]) === m[2] : m[1] === "gt" ? r[k] > m[2] : r[k] < m[2]); }));
  if (q.method === "GET") return [200, (q.headers.accept || "").includes("vnd.pgrst.object") ? hit[0] : hit];
  if (q.method === "DELETE") { tables[table] = rows.filter((r) => !hit.includes(r)); return [200, []]; }
  const row = [JSON.parse(body)].flat()[0], on = url.searchParams.get("on_conflict");
  const rest = on ? rows.filter((r) => r[on] !== row[on]) : rows;
  if (rest.some((r) => keys[table].some((k) => r[k] === row[k]))) return [409, { code: "23505", message: "duplicate" }];
  tables[table] = [...rest, row]; return [201, []];
});
const portalServer = await serve(9951, async (q, body) => portalDown ? [503, {}] : portal.verify(body));

/* ---------- the app ---------- */
const APP = "http://localhost:3055";
const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", "3055"], { stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, PORTAL_URL: "http://127.0.0.1:9951", SUPABASE_SERVICE_ROLE_KEY: "svc",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:9950", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon", NEXT_PUBLIC_ROOT_DOMAIN: "localhost:3055", NEXT_PUBLIC_APP_HOST: "localhost:3055", NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" } });
const stop = (code) => { app.kill(); supabase.close(); portalServer.close(); process.exit(code); };
setTimeout(() => { console.log("FAIL took longer than 50 seconds"); stop(1); }, 50_000).unref();
for (let i = 0; i < 80; i++) { try { await fetch(APP + "/login"); break; } catch { await new Promise((r) => setTimeout(r, 250)); } }

function browser() {
  const jar = {};
  const send = async (url, form) => {
    const res = await fetch(url.startsWith("http") ? url : APP + url, { method: form ? "POST" : "GET", body: form, redirect: "manual", headers: { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; "), ...(form ? { origin: APP } : {}) } });
    for (const c of res.headers.getSetCookie()) { const [, k, v] = c.match(/^([^=]+)=([^;]*)/); if (v && !/max-age=0|1970/i.test(c)) jar[k] = v; else delete jar[k]; }
    return { status: res.status, to: (res.headers.get("location") || "").replace(APP, ""), html: await res.text() };
  };
  const press = async (label) => { const { html } = await send("/auth/connect"); const f = [...html.matchAll(/<form[\s\S]*?<\/form>/g)].map((m) => m[0]).find((x) => x.includes(">" + label + "<")); if (!f) return { status: 0, to: "", html };
    const d = new FormData(); for (const m of f.matchAll(/<input[^>]*name="([^"]+)"(?:[^>]*value="([^"]*)")?/g)) d.append(m[1], (m[2] || "").replace(/&quot;/g, '"').replace(/&amp;/g, "&")); return send("/auth/connect", d); };
  return { jar, send, press, signedIn: () => Object.keys(jar).some((k) => k.includes("auth-token")),
    usual: async (u) => { const t = "mail" + Math.random(); once.set(t, u); return send(`/auth/callback?token_hash=${t}&type=email&next=/auth/connect`); },
    portal: async (n) => { const s = await send("/auth/portal"), back = await portal.ticket(n, s.to); return { back, ...(await send(back)) }; } };
}

try {
  ok((await browser().send("/login")).html.includes('href="/auth/portal"'), "the sign-in page has the button");
  const m = browser(); let r = await m.portal("maria");
  ok(r.to === "/auth/connect" && !m.signedIn(), "the first time, a Portal login does not open any account");
  r = await m.send("/auth/connect"); ok(r.html.includes("Maria Santos") && r.html.includes("/login?next=/auth/connect"), "the page greets the person and asks for the usual sign-in");
  r = await m.usual(users.u1); ok(r.to === "/auth/connect" && m.signedIn(), "the usual sign-in still works, and comes back to connect");
  r = await m.press("Connect"); ok(r.to === "/dashboard" && tables.portal_links[0]?.user_id === users.u1.id, "pressing Connect connects the two");
  const m2 = browser(), again = await m2.portal("maria");
  ok(again.to === "/dashboard" && m2.signedIn() && emails === 0, "after that, the Portal login opens the account with no email");
  const page = await m2.send("/auth/connect"); ok(!page.html.includes(">Connect<"), "nothing is left waiting to connect");

  const thief = browser(); r = await thief.send(again.back); ok(r.to.includes("problem=expired") && !thief.signedIn(), "someone else's ticket link does nothing in another browser");
  thief.jar.tvc_portal_state = new URL(again.back).searchParams.get("state"); r = await thief.send(again.back); ok(r.to.includes("problem=expired") && !thief.signedIn(), "a ticket already used is refused, even with its state");
  const w = browser(), s = await w.send("/auth/portal"), other = await portal.ticket("maria", s.to.replace("tool=growthos", "tool=circle"));
  r = await w.send(`/auth/portal/callback?ticket=${new URL(other).searchParams.get("ticket")}&state=${new URL(s.to).searchParams.get("state")}`); ok(r.to.includes("problem=") && !w.signedIn(), "a ticket made for another site is refused");
  const b = browser(); await b.portal("bea"); await b.usual(users.u1); r = await b.press("Connect");
  ok(r.to.includes("problem=taken") && tables.portal_links.length === 1, "an account already connected cannot be taken over by a second login");
  const c = browser(); await c.portal("bea"); await c.usual(users.u2); r = await c.press("Not now"); ok(r.to === "/dashboard" && tables.portal_links.length === 1, '"Not now" connects nothing');
  portalDown = true; const z = browser(); r = await z.portal("maria"); ok(r.to.includes("problem=unavailable") && !z.signedIn(), "if the Portal is down, the page says so");
  ok(!anonTouched, "only the server's own key touches the connection tables");
} catch (e) { console.error(e); failed++; }
console.log(failed ? `\n${failed} check(s) failed` : "\nAll Portal sign-in checks passed.");
stop(failed ? 1 : 0);
