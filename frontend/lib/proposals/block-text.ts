/**
 * Proposal sections are usually text, but some (deliverables, pricing) are stored as lists or objects. The block editor shows
 * every section as text, so anything else is turned into readable lines instead of crashing the page.
 */
export function blockText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map((v) => lineFor(v)).filter(Boolean).join("\n");
  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).map(([k, v]) => `${k}: ${lineFor(v)}`).join("\n");
  }
  return "";
}

function lineFor(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v !== "object") return `- ${String(v)}`;
  const o = v as Record<string, unknown>;
  const head = String(o.title ?? o.name ?? o.item ?? o.label ?? "").trim();
  const rest = String(o.description ?? o.detail ?? o.text ?? o.benefit ?? "").trim();
  const price = o.price_brl ?? o.price ?? o.value;
  const parts = [head, rest, price !== undefined && price !== null && price !== "" ? String(price) : ""].filter(Boolean);
  return parts.length ? `- ${parts.join(" — ")}` : `- ${JSON.stringify(v)}`;
}

export const isTextValue = (value: unknown): boolean => typeof value === "string";
