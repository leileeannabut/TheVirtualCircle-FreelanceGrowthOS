import "server-only";

/** Is the TXT record there? Asked over HTTPS, because the server has no DNS lookup of its own. */
export async function hasVerificationRecord(hostname: string, token: string) {
  const res = await fetch(`https://cloudflare-dns.com/dns-query?type=TXT&name=${encodeURIComponent(`_tvc-verify.${hostname}`)}`,
    { headers: { accept: "application/dns-json" }, cache: "no-store" });
  if (!res.ok) return false;
  const j = (await res.json()) as { Answer?: { data: string }[] };
  return !!j.Answer?.some((a) => a.data.replace(/"/g, "").trim() === token);
}

/** Cloudflare for SaaS: makes our site answer on the VA's address, with its own certificate. */
async function cf(path: string, init: RequestInit) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${process.env.CLOUDFLARE_ZONE_ID}/custom_hostnames${path}`, {
    ...init, headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`, "Content-Type": "application/json" },
  });
  return (await res.json()) as { success: boolean; result?: { id: string }; errors?: { message: string }[] };
}
export async function addHostname(hostname: string) {
  const j = await cf("", { method: "POST", body: JSON.stringify({ hostname, ssl: { method: "http", type: "dv" } }) });
  if (!j.success) console.error("custom hostname", hostname, j.errors?.map((e) => e.message).join("; "));
  return j.success ? j.result!.id : null;
}
export const removeHostname = (id: string) => cf(`/${id}`, { method: "DELETE" });
