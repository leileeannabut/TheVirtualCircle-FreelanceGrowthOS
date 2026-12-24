/** Reads a CSV file: quotes, commas or semicolons or tabs, any line ending. */
export function parseCsv(text: string): string[][] {
  text = text.replace(/^\uFEFF/, "");
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const sep = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0]!;
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (ch !== "\r") cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
}

const COLUMNS: Record<string, string[]> = {
  email: ["email", "email address", "e-mail", "e-mail address", "work email", "e-mail 1 - value"],
  first_name: ["first name", "firstname", "given name"],
  last_name: ["last name", "lastname", "surname", "family name"],
  name: ["name", "full name", "contact", "contact name"],
  company_name: ["company", "company name", "organization", "organisation", "business"],
  title: ["title", "job title", "position", "role"],
  phone: ["phone", "phone number", "mobile"],
  linkedin_url: ["linkedin", "linkedin url", "profile url", "url"],
  opener: ["opening line", "opener", "icebreaker", "personal line"],
};

export type ImportRow = Record<"email" | "first_name" | "last_name" | "company_name" | "title" | "phone" | "linkedin_url" | "opener", string>;

/** Rows with an email, matched by the names in the first line. Null when there is no email column. LinkedIn puts notes above that line. */
export function readLeads(text: string): ImportRow[] | null {
  const rows = parseCsv(text);
  const norm = (s: string) => s.toLowerCase().replace(/_/g, " ").trim();
  const head = rows.slice(0, 6).findIndex((r) => r.some((c) => COLUMNS.email!.includes(norm(c))));
  if (head < 0) return null;
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, names]) => [k, rows[head]!.findIndex((c) => names.includes(norm(c)))]));
  return rows.slice(head + 1).map((r) => {
    const get = (k: string, max = 200) => (at[k]! >= 0 ? (r[at[k]!] ?? "").slice(0, max) : "");
    const [first = "", ...rest] = get("name").split(/\s+/);
    return { email: get("email").toLowerCase(), first_name: get("first_name") || first, last_name: get("last_name") || rest.join(" "),
             company_name: get("company_name"), title: get("title"), phone: get("phone"), linkedin_url: safeUrl(get("linkedin_url", 400)) ?? "", opener: get("opener", 500) };
  }).filter((r) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.email));
}

/** Only web addresses may become links. */
export function safeUrl(v: string | null | undefined): string | null {
  if (!v) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    return /^https?:$/.test(u.protocol) && u.hostname.includes(".") ? u.href : null;
  } catch { return null; }
}
