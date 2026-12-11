/**
 * Company listing for GET /api/emails/ab-audience.
 * Loads all name matches (paged), counts contacts, then ranks/filters before the 50 cut.
 */
import { PAGE_SIZE } from "@/lib/email-ab/audience";
import { rankCompaniesForPicker } from "@/lib/email-ab/audience-client";

export const AB_AUDIENCE_COMPANY_LIMIT = 50;

type Sb = {
  from: (table: string) => any;
};

type CompanyRow = { id: string; company_name: string; industry: string | null };

async function contactCountsForTenant(
  sb: Sb,
  tenantId: string,
  companyIds?: string[],
): Promise<{ counts: Record<string, number>; error: string | null }> {
  const counts: Record<string, number> = {};
  for (let from = 0; ; from += PAGE_SIZE) {
    let q = sb
      .from("contacts")
      .select("company_id")
      .eq("tenant_id", tenantId)
      .not("company_id", "is", null)
      .order("id")
      .range(from, from + PAGE_SIZE - 1);
    if (companyIds && companyIds.length > 0) {
      q = q.in("company_id", companyIds);
    }
    const { data: cs, error: cErr } = await q;
    if (cErr) return { counts, error: cErr.message };
    for (const c of (cs ?? []) as Array<{ company_id: string | null }>) {
      if (!c.company_id) continue;
      counts[c.company_id] = (counts[c.company_id] ?? 0) + 1;
    }
    if ((cs ?? []).length < PAGE_SIZE) break;
  }
  return { counts, error: null };
}

/** Page all tenant companies; optional case-insensitive name filter (no early limit). */
export async function loadAllCompanies(
  sb: Sb,
  tenantId: string,
  nameIlike?: string | null,
): Promise<{ rows: CompanyRow[]; error: string | null }> {
  const rows: CompanyRow[] = [];
  const term = nameIlike?.trim() || null;
  for (let from = 0; ; from += PAGE_SIZE) {
    let q = sb
      .from("companies")
      .select("id, company_name, industry")
      .eq("tenant_id", tenantId)
      .order("company_name")
      .order("id")
      .range(from, from + PAGE_SIZE - 1);
    if (term) q = q.ilike("company_name", `%${term}%`);
    const { data, error } = await q;
    if (error) return { rows, error: error.message };
    for (const r of (data ?? []) as CompanyRow[]) rows.push(r);
    if ((data ?? []).length < PAGE_SIZE) break;
  }
  return { rows, error: null };
}

/**
 * List companies for the A/B picker: page matches → count contacts → rank/filter → limit 50.
 * Applies with_contacts before the cut so late contact-bearing matches are not dropped.
 */
export async function listCompaniesForAbAudience(
  sb: Sb,
  tenantId: string,
  opts: { q?: string | null; withContactsOnly: boolean },
): Promise<
  | { ok: true; data: Array<{ id: string; name: string; industry: string | null; contact_count: number }> }
  | { ok: false; error: string }
> {
  const q = (opts.q ?? "").trim();
  const [{ rows, error: cErr }, { counts, error: countErr }] = await Promise.all([
    loadAllCompanies(sb, tenantId, q || null),
    contactCountsForTenant(sb, tenantId),
  ]);
  if (cErr) return { ok: false, error: cErr };
  if (countErr) return { ok: false, error: countErr };

  const ranked = rankCompaniesForPicker({
    companies: rows.map((r) => ({ id: r.id, name: r.company_name, industry: r.industry })),
    counts,
    q,
    withContactsOnly: opts.withContactsOnly,
    limit: AB_AUDIENCE_COMPANY_LIMIT,
  });
  return { ok: true, data: ranked };
}
