import "server-only";
import { decrypt, keyed } from "@/lib/secrets";
import { protocol, ROOT_DOMAIN, storefrontUrl } from "@/lib/hosts";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.send";

type Person = { first_name?: string | null; last_name?: string | null; company?: string | null; title?: string | null; opener?: string | null };
export function fillTemplate(text: string, p: Person, extra: { storefront_url: string; my_name: string }) {
  const values: Record<string, string> = {
    first_name: p.first_name || "there", last_name: p.last_name || "", company: p.company || "your business", title: p.title || "",
    icebreaker: p.opener || "", ...extra,
  };
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, k: string) => values[k] ?? all).replace(/\n{3,}/g, "\n\n").trim();
}

const line = (s: string) => s.replace(/[\r\n]+/g, " ").trim();
/** A header with letters outside ASCII, cut into the short pieces mail programs accept. */
export function encodeHeader(s: string) {
  s = line(s);
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  const parts: string[] = [];
  let part = "";
  for (const ch of s) {
    if (Buffer.byteLength(part + ch) > 42) { parts.push(part); part = ""; }
    part += ch;
  }
  parts.push(part);
  return parts.map((x) => `=?UTF-8?B?${Buffer.from(x).toString("base64")}?=`).join("\r\n ");
}

export function buildEmail(m: { from: string; fromName: string; to: string; subject: string; text: string; unsubscribe: string }) {
  const name = encodeHeader(m.fromName.replace(/["\\]/g, ""));
  return [
    `From: ${name.startsWith("=?") ? name : `"${name}"`} <${line(m.from)}>`, `To: <${line(m.to)}>`, `Subject: ${encodeHeader(m.subject)}`,
    `List-Unsubscribe: <${m.unsubscribe}>`, "List-Unsubscribe-Post: List-Unsubscribe=One-Click",
    "MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "",
    Buffer.from(m.text.replace(/\r?\n/g, "\r\n")).toString("base64").replace(/.{76}/g, "$&\r\n"),
  ].join("\r\n");
}

/** Google says the key no longer works, so the VA has to connect again. */
class KeyRefused extends Error {}
async function accessToken(sealed: string): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!,
                                refresh_token: decrypt("gmail", sealed), grant_type: "refresh_token" }),
  });
  const j = (await res.json()) as { access_token?: string; error?: string };
  if (j.error === "invalid_grant") throw new KeyRefused();
  if (!j.access_token) throw new Error(`token ${res.status}`);
  return j.access_token;
}

type Claim = Person & {
  message_id: string; from: string; from_name: string | null; secret: string | null; to: string; token: string; subject: string | null; body: string;
  first_subject: string | null; thread: string | null; address: string; slug: string; my_name: string;
};

/** Sends what is due: at most one email per mailbox each time. Called every five minutes (worker.mjs). */
export async function sendDueEmails() {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("claim_outreach", { p_limit: 8 });
  if (error) throw new Error(`claim_outreach: ${error.message}`);
  const results = await Promise.all(((data ?? []) as Claim[]).map(async (c) => {
    const extra = { storefront_url: `${storefrontUrl(c.slug)}?t=${c.token}`, my_name: c.my_name };
    const root = `${protocol}://${ROOT_DOMAIN}`;
    const subject = line(fillTemplate(c.subject || (c.first_subject ? `Re: ${c.first_subject}` : "Hello"), c, extra));
    const text = `${fillTemplate(c.body, c, extra)}\n\n--\n${c.my_name}, ${line(c.address)}\nPrefer not to hear from me? ${root}/unsubscribe/${c.token}`;
    let sent = false, disconnect = false, id: string | null = null, thread: string | null = null;
    try {
      if (!c.secret) throw new KeyRefused();
      const key = await accessToken(c.secret);
      const raw = buildEmail({ from: c.from, fromName: c.from_name || c.my_name, to: c.to, subject, text, unsubscribe: `${root}/api/public/unsubscribe/${c.token}` });
      const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
        method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ raw: Buffer.from(raw).toString("base64url"), ...(c.thread && !c.subject ? { threadId: c.thread } : {}) }),
      });
      if (res.status === 401) throw new KeyRefused();
      if (!res.ok) throw new Error(`gmail ${res.status}`);
      const j = (await res.json()) as { id: string; threadId: string };
      sent = true; id = j.id; thread = j.threadId;
    } catch (e) {
      disconnect = e instanceof KeyRefused;
      console.error("outreach email not sent", c.message_id, disconnect ? "key refused" : (e as Error).message);
    }
    const done = await admin.rpc("finish_outreach", { p_message: c.message_id, p_sent: sent, p_subject: subject, p_body: text, p_provider_id: id, p_thread: thread, p_disconnect: disconnect });
    if (done.error) console.error("finish_outreach", done.error.message);
    return sent;
  }));
  return { sent: results.filter(Boolean).length, failed: results.filter((x) => !x).length };
}

export const cronKey = () => keyed("cron", "run");
