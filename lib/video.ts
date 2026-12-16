/** Only embed allow-listed providers, always as a canonical embed URL (no raw user HTML). */
export function toSafeVideoEmbed(url: string | null): string | null {
  if (!url) return null;
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  const host = u.hostname.replace(/^www\./, "");
  if (host === "youtube.com" || host === "m.youtube.com") {
    const id = u.searchParams.get("v");
    return id && /^[\w-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
  }
  if (host === "youtu.be") {
    const id = u.pathname.slice(1);
    return /^[\w-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
  }
  if (host === "vimeo.com") {
    const id = u.pathname.split("/").filter(Boolean)[0];
    return id && /^\d+$/.test(id) ? `https://player.vimeo.com/video/${id}?dnt=1` : null;
  }
  if (host === "loom.com") {
    const id = u.pathname.split("/").filter(Boolean)[1];
    return id && /^[a-f0-9]{32}$/.test(id) ? `https://www.loom.com/embed/${id}` : null;
  }
  return null;
}
