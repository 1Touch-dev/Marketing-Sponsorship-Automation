/**
 * Where to go after signing in. The path arrives in the address as ?from=. It may be encoded once or (older links) twice, and it
 * must stay on this site: only a path that starts with a single "/" is accepted, anything else goes to the home page.
 */
export function safeReturnPath(raw: string | null | undefined): string {
  let value = raw ?? "/";
  for (let i = 0; i < 2; i++) {
    try {
      const decoded = decodeURIComponent(value);
      if (decoded === value) break;
      value = decoded;
    } catch { break; }
  }
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  if (value === "/login" || value.startsWith("/login?")) return "/";
  return value;
}
