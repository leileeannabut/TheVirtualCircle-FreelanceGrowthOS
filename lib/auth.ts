/** Only same-origin relative paths: blocks open redirects via ?next=https://evil.example or //evil.example */
export function safeNext(next: unknown) {
  return typeof next === "string" && /^\/(?!\/)[\w\-/?=&%.]*$/.test(next) ? next : "/dashboard";
}
