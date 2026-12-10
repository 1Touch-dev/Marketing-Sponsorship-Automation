/** Pure helpers for the A/B audience picker (no React) so they can be unit-tested. */
import { parseRecipientPaste } from "./merge";

export type AudienceMode = "companies" | "contacts" | "paste";

export type PickedCompany = { id: string; name: string; contact_count: number };
export type PickedContact = { id: string; email: string; name: string | null; company_name: string | null };

export type AudienceValue = {
  mode: AudienceMode;
  companies: PickedCompany[];
  contacts: PickedContact[];
  paste: string;
};

export const EMPTY_AUDIENCE: AudienceValue = { mode: "companies", companies: [], contacts: [], paste: "" };

/** The three modes are exclusive: only the active one is sent. */
export function audiencePayload(v: AudienceValue): {
  company_ids?: string[];
  contact_ids?: string[];
  recipients?: Array<{ email: string; first_name: string | null }>;
} {
  if (v.mode === "companies") return { company_ids: v.companies.map((c) => c.id) };
  if (v.mode === "contacts") return { contact_ids: v.contacts.map((c) => c.id) };
  return { recipients: parseRecipientPaste(v.paste) };
}

/** What the picker shows as the count. For companies it is an upper bound (server dedupes and filters). */
export function audienceEstimate(v: AudienceValue): { count: number; upTo: boolean } {
  if (v.mode === "companies") return { count: v.companies.reduce((n, c) => n + c.contact_count, 0), upTo: true };
  if (v.mode === "contacts") return { count: v.contacts.length, upTo: false };
  return { count: parseRecipientPaste(v.paste).length, upTo: false };
}

export function audienceIsEmpty(v: AudienceValue): boolean {
  if (v.mode === "companies") return v.companies.length === 0;
  if (v.mode === "contacts") return v.contacts.length === 0;
  return parseRecipientPaste(v.paste).length === 0;
}

/** Recipients we know have no first name (paste rows, or picked contacts without a name). */
export function missingFirstNames(v: AudienceValue): number {
  if (v.mode === "paste") return parseRecipientPaste(v.paste).filter((r) => !r.first_name).length;
  if (v.mode === "contacts") return v.contacts.filter((c) => !c.name?.trim()).length;
  return 0;
}

export const SKIP_LABELS: Record<string, string> = {
  no_contacts: "company has no contacts",
  company_not_found: "company not found",
  contact_not_found: "contact not found",
  invalid_email: "no usable email address",
  duplicate_email: "same email already in the list",
  standing: "blocked (suppressed / opted out / not checked)",
};
