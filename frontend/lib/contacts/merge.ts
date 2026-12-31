/**
 * Saving a contact whose email is already stored for that company updates it. Fields the new request leaves empty must keep what
 * is already there, otherwise saving only a name wipes the title, phone and notes.
 */
const EMPTY = (v: unknown) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

export function mergeIntoExisting<T extends Record<string, unknown>>(incoming: T, existing: Record<string, unknown> | null | undefined): T {
  if (!existing) return incoming;
  const out: Record<string, unknown> = { ...incoming };
  for (const [key, value] of Object.entries(incoming)) {
    if (EMPTY(value) && !EMPTY(existing[key])) out[key] = existing[key];
  }
  return out as T;
}

export function contactKey(companyId: string, email: string): string {
  return `${companyId}|${email.trim().toLowerCase()}`;
}

/** A readable reason for a refused contact, instead of "Invalid payload". */
export function contactIssueMessage(issues: Array<{ path?: Array<string | number>; message?: string }>): string {
  const fields = new Set(issues.map((i) => String(i.path?.filter((p) => typeof p === "string").slice(-1)[0] ?? "")));
  if (fields.has("email")) return "That email address is not valid. Check it and try again.";
  if (fields.has("company_id")) return "Choose the company this contact belongs to.";
  return "Some contact details are not valid. Check them and try again.";
}
