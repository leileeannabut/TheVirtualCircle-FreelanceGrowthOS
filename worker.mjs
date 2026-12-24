// The Worker that Cloudflare runs: the site as OpenNext builds it, plus the job that sends due outreach emails (wrangler.jsonc > triggers).
import { createHmac } from "node:crypto";
import site from "./.open-next/worker.js";

export default {
  fetch: site.fetch,
  async scheduled(_event, env, ctx) {
    const secret = env.APP_SECRET || env.SUPABASE_SERVICE_ROLE_KEY;
    if (!secret) return; // nothing is set up yet
    const key = createHmac("sha256", secret).update("cron:run").digest("hex"); // the same as cronKey() in lib/outreach.ts
    const res = await site.fetch(new Request("https://job.internal/api/cron/run", { method: "POST", headers: { authorization: `Bearer ${key}` } }), env, ctx);
    if (!res.ok) throw new Error(`cron ${res.status}`);
  },
};
