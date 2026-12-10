/**
 * Server-side audience resolution for Email / Campaign A/B create.
 *
 *   company_ids + contact_ids  →  expand from the CRM (tenant-scoped, paged)
 *   + pasted recipients        →  merge (CRM wins on IDs; paste only fills a missing first name)
 *   dedupe by email            →  filterRecipients (standing: suppressions / channel checks)
 *   cap at MAX_AUDIENCE        →  ready for planAssignments
 *
 * The UI is never the only resolver: ids are re-read here, scoped to the tenant.
 * Everything that is dropped comes back in `skipped` with a reason.
 */
import { filterRecipients } from "../contacts/store";
import { dedupeRecipients, normalizeEmail, type RecipientInput } from "./assign";
import { firstNameFromFullName } from "./merge";

type Sb = any;

export const MAX_AUDIENCE = 500;
/** Refuse to even run the standing filter on an absurd expansion. */
export const MAX_EXPANDED = 5000;
/** PostgREST puts `.in()` ids in the URL; keep each call short. */
export const ID_CHUNK = 100;
/** Supabase returns at most 1000 rows per request (config.toml max_rows). */
export const PAGE_SIZE = 1000;

export type AudienceSkipReason =
  | "no_contacts"
  | "company_not_found"
  | "contact_not_found"
  | "invalid_email"
  | "duplicate_email"
  | "standing";

export type AudienceSkip = {
  reason: AudienceSkipReason;
  email?: string;
  company_id?: string;
  contact_id?: string;
  detail?: string;
};

export type AudienceInput = {
  company_ids?: string[];
  contact_ids?: string[];
  recipients?: Array<{
    email: string;
    contact_id?: string | null;
    company_id?: string | null;
    first_name?: string | null;
  }>;
};

export type AudienceResult =
  | { ok: true; recipients: RecipientInput[]; skipped: AudienceSkip[]; enforced: boolean }
  | { ok: false; status: number; error: string; skipped: AudienceSkip[] };

type ContactRow = {
  id: string;
  company_id: string | null;
  email: string | null;
  full_name: string | null;
};

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Page through a query until a short page comes back. */
async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<{ rows: T[]; error: string | null }> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) return { rows, error: error.message };
    const got = (data ?? []) as T[];
    rows.push(...got);
    if (got.length < PAGE_SIZE) break;
  }
  return { rows, error: null };
}

const CONTACT_COLS = "id, company_id, email, full_name";

async function contactsByIds(sb: Sb, tenantId: string, ids: string[]) {
  const rows: ContactRow[] = [];
  for (const part of chunk(ids, ID_CHUNK)) {
    const r = await fetchAllPages<ContactRow>((from, to) =>
      sb
        .from("contacts")
        .select(CONTACT_COLS)
        .eq("tenant_id", tenantId)
        .in("id", part)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    );
    if (r.error) return { rows, error: r.error };
    rows.push(...r.rows);
  }
  return { rows, error: null as string | null };
}

async function contactsByCompanies(sb: Sb, tenantId: string, companyIds: string[]) {
  const rows: ContactRow[] = [];
  for (const part of chunk(companyIds, ID_CHUNK)) {
    const r = await fetchAllPages<ContactRow>((from, to) =>
      sb
        .from("contacts")
        .select(CONTACT_COLS)
        .eq("tenant_id", tenantId)
        .in("company_id", part)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    );
    if (r.error) return { rows, error: r.error };
    rows.push(...r.rows);
  }
  return { rows, error: null as string | null };
}

async function tenantCompanyIds(sb: Sb, tenantId: string, ids: string[]) {
  const found = new Set<string>();
  for (const part of chunk(ids, ID_CHUNK)) {
    const { data, error } = await sb.from("companies").select("id").eq("tenant_id", tenantId).in("id", part);
    if (error) return { found, error: error.message as string | null };
    for (const row of (data ?? []) as Array<{ id: string }>) found.add(row.id);
  }
  return { found, error: null as string | null };
}

export async function resolveAudience(sb: Sb, tenantId: string, input: AudienceInput): Promise<AudienceResult> {
  const skipped: AudienceSkip[] = [];
  const fail = (status: number, error: string): AudienceResult => ({ ok: false, status, error, skipped });

  const companyIds = Array.from(new Set(input.company_ids ?? []));
  const contactIds = Array.from(new Set(input.contact_ids ?? []));
  const pasted = input.recipients ?? [];
  if (companyIds.length === 0 && contactIds.length === 0 && pasted.length === 0) {
    return fail(400, "Pick at least one company or contact, or paste recipients.");
  }

  // ── 1. expand the CRM picks (explicit contacts first, then whole companies) ──
  const crm: ContactRow[] = [];

  if (contactIds.length > 0) {
    const r = await contactsByIds(sb, tenantId, contactIds);
    if (r.error) return fail(500, r.error);
    const got = new Set(r.rows.map((c) => c.id));
    for (const id of contactIds) if (!got.has(id)) skipped.push({ reason: "contact_not_found", contact_id: id });
    crm.push(...r.rows);
  }

  if (companyIds.length > 0) {
    const own = await tenantCompanyIds(sb, tenantId, companyIds);
    if (own.error) return fail(500, own.error);
    const valid = companyIds.filter((id) => own.found.has(id));
    for (const id of companyIds) if (!own.found.has(id)) skipped.push({ reason: "company_not_found", company_id: id });
    const r = await contactsByCompanies(sb, tenantId, valid);
    if (r.error) return fail(500, r.error);
    const withContacts = new Set(r.rows.map((c) => c.company_id));
    for (const id of valid) if (!withContacts.has(id)) skipped.push({ reason: "no_contacts", company_id: id });
    crm.push(...r.rows);
  }

  // ── 2. CRM rows → recipients (blank / invalid emails are reported, not dropped silently) ──
  const merged: RecipientInput[] = [];
  const seen = new Map<string, RecipientInput>();
  for (const c of crm) {
    const email = normalizeEmail(c.email ?? "");
    if (!email || !email.includes("@")) {
      skipped.push({ reason: "invalid_email", contact_id: c.id, email: c.email ?? undefined });
      continue;
    }
    if (seen.has(email)) {
      skipped.push({ reason: "duplicate_email", email, contact_id: c.id });
      continue;
    }
    const rec: RecipientInput = {
      email,
      contact_id: c.id,
      company_id: c.company_id,
      first_name: firstNameFromFullName(c.full_name),
    };
    seen.set(email, rec);
    merged.push(rec);
  }

  // ── 3. pasted rows: never trust client-supplied ids — keep only ones this tenant owns ──
  const pastedContactIds = Array.from(
    new Set(pasted.map((r) => r.contact_id).filter((v): v is string => Boolean(v))),
  );
  const pastedCompanyIds = Array.from(
    new Set(pasted.map((r) => r.company_id).filter((v): v is string => Boolean(v))),
  );
  let ownContacts = new Map<string, string | null>(); // id → company_id
  let ownCompanies = new Set<string>();
  if (pastedContactIds.length > 0) {
    const r = await contactsByIds(sb, tenantId, pastedContactIds);
    if (r.error) return fail(500, r.error);
    ownContacts = new Map(r.rows.map((c) => [c.id, c.company_id]));
  }
  if (pastedCompanyIds.length > 0) {
    const r = await tenantCompanyIds(sb, tenantId, pastedCompanyIds);
    if (r.error) return fail(500, r.error);
    ownCompanies = r.found;
  }

  for (const p of pasted) {
    const email = normalizeEmail(p.email);
    if (!email || !email.includes("@")) {
      skipped.push({ reason: "invalid_email", email: p.email });
      continue;
    }
    const first = p.first_name?.trim() || null;
    const existing = seen.get(email);
    if (existing) {
      // CRM ids win; paste only fills a missing first name.
      if (!existing.first_name && first) existing.first_name = first;
      continue;
    }
    const contactId = p.contact_id && ownContacts.has(p.contact_id) ? p.contact_id : null;
    const companyId =
      p.company_id && ownCompanies.has(p.company_id)
        ? p.company_id
        : contactId
          ? (ownContacts.get(contactId) ?? null)
          : null;
    const rec: RecipientInput = { email, contact_id: contactId, company_id: companyId, first_name: first };
    seen.set(email, rec);
    merged.push(rec);
  }

  const deduped = dedupeRecipients(merged);
  if (deduped.length > MAX_EXPANDED) {
    return fail(400, `That audience expands to ${deduped.length} recipients. Narrow it (max ${MAX_AUDIENCE} per test).`);
  }
  if (deduped.length === 0) {
    return fail(400, "No sendable recipients: the selection has no usable email addresses.");
  }

  // ── 4. standing: suppressions / channel checks (send still re-checks with checkSend) ──
  const standing = await filterRecipients(sb, tenantId, deduped.map((r) => r.email));
  if (
    standing.enforced &&
    standing.allowed.length === 0 &&
    standing.skipped.length > 0 &&
    standing.skipped.every((s) => s.reason === "could not be checked")
  ) {
    return fail(503, "Could not check who may be contacted right now. Nothing was created — try again.");
  }
  for (const s of standing.skipped) skipped.push({ reason: "standing", email: s.email, detail: s.reason });
  const allowedSet = new Set(standing.allowed.map(normalizeEmail));
  const recipients = deduped.filter((r) => allowedSet.has(r.email));

  if (recipients.length === 0) {
    return fail(400, "Everyone in this selection is blocked by contact standing (suppressed or opted out).");
  }
  if (recipients.length > MAX_AUDIENCE) {
    return fail(
      400,
      `${recipients.length} recipients after removing duplicates and blocked contacts; the maximum per test is ${MAX_AUDIENCE}.`,
    );
  }

  return { ok: true, recipients, skipped, enforced: standing.enforced };
}

/** Compact summary for audit metadata / UI. */
export function summarizeSkipped(skipped: AudienceSkip[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of skipped) out[s.reason] = (out[s.reason] ?? 0) + 1;
  return out;
}
