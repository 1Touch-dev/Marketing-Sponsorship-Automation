/**
 * Client-safe placeholder helpers — no server imports.
 * Used by Email A/B create form (client) and by template-engine / merge (server).
 */

/** Return unresolved `{{...}}` and `[Nome]`-style tokens in text. */
export function hasUnresolvedVariables(text: string): string[] {
  const unresolved: string[] = [];
  const bracketMatches = text.match(/\[[A-Z][a-záéíóúâêîôûãõç]+\]/g) ?? [];
  const handlebarMatches = text.match(/\{\{[^}]+\}\}/g) ?? [];
  unresolved.push(...bracketMatches, ...handlebarMatches);
  return unresolved;
}

/** @deprecated Use hasUnresolvedVariables() which returns the list */
export function emailHasUnresolved(text: string): boolean {
  return hasUnresolvedVariables(text).length > 0;
}
