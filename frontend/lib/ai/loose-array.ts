/**
 * Reads the objects of a JSON array out of model text that may have been cut off before it closed. A reply that stops in the
 * middle of the last entry still yields every complete entry before it, instead of nothing.
 */
export function completeObjectsFromArray<T = Record<string, unknown>>(text: string, key: string): T[] {
  const start = text.indexOf(`"${key}"`);
  if (start === -1) return [];
  const open = text.indexOf("[", start);
  if (open === -1) return [];
  const out: T[] = [];
  let depth = 0, objStart = -1, inString = false, escaped = false;
  for (let i = open + 1; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === "{") { if (depth === 0) objStart = i; depth++; }
    else if (ch === "}") {
      depth--;
      if (depth === 0 && objStart !== -1) {
        try { out.push(JSON.parse(text.slice(objStart, i + 1)) as T); } catch { /* skip a broken entry */ }
        objStart = -1;
      }
    } else if (ch === "]" && depth === 0) break;
  }
  return out;
}
