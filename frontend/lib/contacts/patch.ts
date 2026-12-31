/**
 * What a contact edit may change. Only these fields are written, so a request cannot move a
 * contact to another company or tenant or touch internal columns, and an email must look like one.
 */

const TEXT_FIELDS = ["full_name", "title", "department", "phone", "linkedin_url", "notes"] as const;
const SENIORITY = ["analyst", "manager", "director", "vp", "c_level"];

export type ContactPatchResult =
  | { ok: true; update: Record<string, string | number | null> }
  | { ok: false; error: string };

export function sanitizeContactPatch(body: unknown): ContactPatchResult {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "Send the fields to change as a JSON object." };
  const input = body as Record<string, unknown>;
  const update: Record<string, string | number | null> = {};

  if ("email" in input) {
    const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "That does not look like an email address." };
    update.email = email;
  }
  for (const key of TEXT_FIELDS) {
    if (!(key in input)) continue;
    const v = input[key];
    if (v !== null && typeof v !== "string") return { ok: false, error: `${key} must be text.` };
    update[key] = v === null ? null : v.trim() || null;
  }
  if ("seniority" in input) {
    const v = input.seniority;
    if (v === null || v === "") update.seniority = null;
    else if (typeof v === "string" && SENIORITY.includes(v.trim().toLowerCase().replace(/[\s-]+/g, "_"))) update.seniority = v.trim().toLowerCase().replace(/[\s-]+/g, "_");
    else return { ok: false, error: `seniority must be one of: ${SENIORITY.join(", ")}.` };
  }
  if ("confidence" in input) {
    const v = input.confidence;
    if (v === null || v === "") update.confidence = null;
    else if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100) update.confidence = Math.round(v);
    else return { ok: false, error: "confidence must be a number from 0 to 100." };
  }
  if (Object.keys(update).length === 0) return { ok: false, error: "Nothing to change: no editable field was sent." };
  return { ok: true, update };
}
