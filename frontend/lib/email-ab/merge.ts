import { hasUnresolvedVariables } from "@/lib/email/template-engine";

/** Tokens filled at send from first_name / contacts.full_name — allowed at create. */
export const MERGE_TOKEN_ALLOWLIST = ["{{nome}}", "{{name}}", "{{Nome}}", "{{Name}}", "[Nome]"];

/** Used when merge tokens are present but the recipient has no first name. */
export const FALLBACK_FIRST_NAME = "there";

export function unresolvedExcludingMergeTokens(text: string): string[] {
  return hasUnresolvedVariables(text).filter(
    (t) => !MERGE_TOKEN_ALLOWLIST.some((a) => a.toLowerCase() === t.toLowerCase()),
  );
}

export function textNeedsFirstNameMerge(text: string): boolean {
  return /\{\{\s*nome\s*\}\}/i.test(text) || /\{\{\s*name\s*\}\}/i.test(text) || /\[Nome\]/.test(text);
}

export function firstNameFromFullName(fullName: string | null | undefined): string | null {
  if (!fullName?.trim()) return null;
  return fullName.trim().split(/\s+/)[0] ?? null;
}

/** Replace known first-name merge tokens; return merged text. */
export function applyFirstNameMerge(text: string, firstName: string | null): string {
  if (!firstName) return text;
  return text
    .replace(/\{\{\s*nome\s*\}\}/gi, firstName)
    .replace(/\{\{\s*name\s*\}\}/gi, firstName)
    .replace(/\[Nome\]/g, firstName);
}

export function stillHasUnresolvedAfterMerge(text: string): string[] {
  return hasUnresolvedVariables(text);
}

/**
 * Parse paste box: one recipient per line.
 * Line formats: `email` or `email,FirstName` or `email\tFirstName`.
 * Does not split the whole paste on commas (that would break email,FirstName).
 */
export function parseRecipientPaste(paste: string): Array<{ email: string; first_name: string | null }> {
  const out: Array<{ email: string; first_name: string | null }> = [];
  for (const rawLine of paste.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const sep = line.includes("\t") ? "\t" : line.includes(",") ? "," : null;
    let email = line;
    let first_name: string | null = null;
    if (sep) {
      const i = line.indexOf(sep);
      email = line.slice(0, i).trim();
      first_name = line.slice(i + 1).trim() || null;
    }
    if (!email.includes("@")) continue;
    out.push({ email, first_name });
  }
  return out;
}
