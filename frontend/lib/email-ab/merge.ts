import { hasUnresolvedVariables } from "@/lib/email/template-engine";

/** Tokens filled at send from first_name / contacts.full_name — allowed at create. */
export const MERGE_TOKEN_ALLOWLIST = ["{{nome}}", "{{name}}", "{{Nome}}", "{{Name}}", "[Nome]"];

export function unresolvedExcludingMergeTokens(text: string): string[] {
  return hasUnresolvedVariables(text).filter(
    (t) => !MERGE_TOKEN_ALLOWLIST.some((a) => a.toLowerCase() === t.toLowerCase()),
  );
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
