import { supabaseAdmin } from "@/lib/supabase/server";
import { isMissingMigration } from "@/lib/proposals/revision-store";
import {
  suggestProposalAbLeader,
  type AbVariantCounts,
  type ProposalAbLeaderResult,
} from "@/lib/proposals/ab-test";

export type ProposalAbMetrics = {
  views: AbVariantCounts;
  unique_visitors: AbVariantCounts;
  interests: AbVariantCounts;
  leading: ProposalAbLeaderResult;
};

type MetricsWindow = { since?: string | null; until?: string | null };

/**
 * Exact A/B view counts from proposal_views (avoids PostgREST's ~1000-row
 * select cap). Null/missing variant is treated as A to match track-view's
 * default. Soft-fails to zeros if the table is missing.
 */
export async function getAbVariantViewCounts(
  sb: ReturnType<typeof supabaseAdmin>,
  proposalId: string,
  since?: string | null,
  until?: string | null,
): Promise<{ A: number; B: number }> {
  try {
    let aQ = sb
      .from("proposal_views" as "companies")
      .select("id", { count: "exact", head: true })
      .eq("proposal_id", proposalId)
      .or("variant.eq.A,variant.is.null");
    let bQ = sb
      .from("proposal_views" as "companies")
      .select("id", { count: "exact", head: true })
      .eq("proposal_id", proposalId)
      .eq("variant", "B");
    if (since) {
      aQ = aQ.gte("created_at", since);
      bQ = bQ.gte("created_at", since);
    }
    if (until) {
      aQ = aQ.lte("created_at", until);
      bQ = bQ.lte("created_at", until);
    }
    const [aRes, bRes] = await Promise.all([aQ, bQ]);

    if (aRes.error && isMissingMigration(aRes.error)) return { A: 0, B: 0 };
    if (bRes.error && isMissingMigration(bRes.error)) return { A: 0, B: 0 };
    if (aRes.error || bRes.error) return { A: 0, B: 0 };

    return { A: aRes.count ?? 0, B: bRes.count ?? 0 };
  } catch {
    return { A: 0, B: 0 };
  }
}

async function getAbUniqueVisitorCounts(
  sb: ReturnType<typeof supabaseAdmin>,
  proposalId: string,
  since?: string | null,
  until?: string | null,
): Promise<AbVariantCounts> {
  try {
    let q = sb
      .from("proposal_views" as "companies")
      .select("variant, visitor_key" as "id")
      .eq("proposal_id", proposalId)
      .not("visitor_key" as "id", "is", null)
      .range(0, 9999);
    if (since) q = q.gte("created_at", since);
    if (until) q = q.lte("created_at", until);
    const { data, error } = await q;
    if (error) return { A: 0, B: 0 };
    const rows = (data as unknown as Array<{ variant: string | null; visitor_key: string | null }>) ?? [];
    const setA = new Set<string>();
    const setB = new Set<string>();
    for (const row of rows) {
      if (!row.visitor_key) continue;
      if (row.variant === "B") setB.add(row.visitor_key);
      else setA.add(row.visitor_key);
    }
    return { A: setA.size, B: setB.size };
  } catch {
    return { A: 0, B: 0 };
  }
}

async function getAbInterestCounts(
  sb: ReturnType<typeof supabaseAdmin>,
  proposalId: string,
  since?: string | null,
  until?: string | null,
): Promise<AbVariantCounts> {
  try {
    let aQ = sb
      .from("proposal_interests" as "companies")
      .select("id", { count: "exact", head: true })
      .eq("proposal_id", proposalId)
      .eq("variant" as "id", "A" as unknown as string);
    let bQ = sb
      .from("proposal_interests" as "companies")
      .select("id", { count: "exact", head: true })
      .eq("proposal_id", proposalId)
      .eq("variant" as "id", "B" as unknown as string);
    if (since) {
      aQ = aQ.gte("created_at", since);
      bQ = bQ.gte("created_at", since);
    }
    if (until) {
      aQ = aQ.lte("created_at", until);
      bQ = bQ.lte("created_at", until);
    }
    const [aRes, bRes] = await Promise.all([aQ, bQ]);
    if (aRes.error || bRes.error) return { A: 0, B: 0 };
    return { A: aRes.count ?? 0, B: bRes.count ?? 0 };
  } catch {
    return { A: 0, B: 0 };
  }
}

/** Full A/B panel metrics in [created_at, winner_picked_at|archived_at]. */
export async function getProposalAbMetrics(
  sb: ReturnType<typeof supabaseAdmin>,
  proposalId: string,
  opts?: MetricsWindow,
): Promise<ProposalAbMetrics> {
  const since = opts?.since ?? null;
  const until = opts?.until ?? null;
  const [views, unique_visitors, interests] = await Promise.all([
    getAbVariantViewCounts(sb, proposalId, since, until),
    getAbUniqueVisitorCounts(sb, proposalId, since, until),
    getAbInterestCounts(sb, proposalId, since, until),
  ]);
  return {
    views,
    unique_visitors,
    interests,
    leading: suggestProposalAbLeader({ uniqueVisitors: unique_visitors, interests }),
  };
}

/**
 * Phase 5 — native engagement analytics (master_report.md Section 4 P0
 * item #3: views, drop-off, time-on-page). Aggregates proposal_views rows
 * (migration 0046) into stats usable both for the proposal detail page and
 * for gone-cold detection.
 */
export interface ProposalEngagementStats {
  view_count: number;
  avg_time_on_page_seconds: number | null;
  avg_max_scroll_pct: number | null;
  last_viewed_at: string | null;
  days_since_last_view: number | null;
}

export async function getProposalEngagementStats(
  sb: ReturnType<typeof supabaseAdmin>,
  proposalId: string,
): Promise<ProposalEngagementStats> {
  const { data } = await sb
    .from("proposal_views" as "companies")
    .select("time_on_page_seconds, max_scroll_pct, created_at")
    .eq("proposal_id", proposalId);

  const rows = (data as unknown as Array<{
    time_on_page_seconds: number | null;
    max_scroll_pct: number | null;
    created_at: string;
  }> | null) ?? [];

  const withTime = rows.filter((r) => typeof r.time_on_page_seconds === "number") as Array<{ time_on_page_seconds: number }>;
  const withScroll = rows.filter((r) => typeof r.max_scroll_pct === "number") as Array<{ max_scroll_pct: number }>;
  const lastViewedAt = rows.length
    ? rows.reduce((max, r) => (r.created_at > max ? r.created_at : max), rows[0].created_at)
    : null;

  return {
    view_count: rows.length,
    avg_time_on_page_seconds: withTime.length
      ? Math.round(withTime.reduce((s, r) => s + r.time_on_page_seconds, 0) / withTime.length)
      : null,
    avg_max_scroll_pct: withScroll.length
      ? Math.round(withScroll.reduce((s, r) => s + r.max_scroll_pct, 0) / withScroll.length)
      : null,
    last_viewed_at: lastViewedAt,
    days_since_last_view: lastViewedAt
      ? Math.floor((Date.now() - new Date(lastViewedAt).getTime()) / 86_400_000)
      : null,
  };
}

/**
 * Per-visitor identified engagement (2026-09-17) — replaces the
 * aggregate-only view count with a per-person breakdown: groups
 * proposal_views rows by visitor_key (an anonymous browser-persisted id
 * that becomes a real name/email once the visitor submits the
 * lead-interest form, see app/api/proposals/[id]/interest). Sessions with
 * no visitor_key at all (e.g. pre-migration rows, or storage blocked in
 * the visitor's browser) are grouped together as a single "unidentified"
 * bucket rather than one row each.
 */
export interface ProposalVisitorSummary {
  visitor_key: string | null;
  name: string | null;
  email: string | null;
  company: string | null;
  view_count: number;
  total_time_on_page_seconds: number;
  max_scroll_pct: number | null;
  first_viewed_at: string;
  last_viewed_at: string;
}

export async function getProposalVisitorBreakdown(
  sb: ReturnType<typeof supabaseAdmin>,
  proposalId: string,
): Promise<ProposalVisitorSummary[]> {
  const { data } = await sb
    .from("proposal_views" as "companies")
    .select("visitor_key, visitor_name, visitor_email, visitor_company, time_on_page_seconds, max_scroll_pct, created_at" as "id")
    .eq("proposal_id", proposalId)
    .order("created_at", { ascending: true });

  const rows = (data as unknown as Array<{
    visitor_key: string | null;
    visitor_name: string | null;
    visitor_email: string | null;
    visitor_company: string | null;
    time_on_page_seconds: number | null;
    max_scroll_pct: number | null;
    created_at: string;
  }> | null) ?? [];

  const byVisitor = new Map<string, ProposalVisitorSummary>();
  for (const row of rows) {
    // Rows with no visitor_key (never identified, or from before this
    // migration) are bucketed together under a fixed key rather than one
    // group per row — there's nothing to distinguish them by.
    const key = row.visitor_key ?? "__unidentified__";
    const existing = byVisitor.get(key);
    if (!existing) {
      byVisitor.set(key, {
        visitor_key: row.visitor_key,
        name: row.visitor_name,
        email: row.visitor_email,
        company: row.visitor_company,
        view_count: 1,
        total_time_on_page_seconds: row.time_on_page_seconds ?? 0,
        max_scroll_pct: row.max_scroll_pct,
        first_viewed_at: row.created_at,
        last_viewed_at: row.created_at,
      });
    } else {
      existing.view_count += 1;
      existing.total_time_on_page_seconds += row.time_on_page_seconds ?? 0;
      existing.max_scroll_pct = Math.max(existing.max_scroll_pct ?? 0, row.max_scroll_pct ?? 0);
      existing.last_viewed_at = row.created_at;
      // A later session's identity (post lead-form submission) supersedes
      // an earlier unidentified one for the same visitor_key.
      if (row.visitor_name) existing.name = row.visitor_name;
      if (row.visitor_email) existing.email = row.visitor_email;
      if (row.visitor_company) existing.company = row.visitor_company;
    }
  }

  return Array.from(byVisitor.values()).sort(
    (a, b) => new Date(b.last_viewed_at).getTime() - new Date(a.last_viewed_at).getTime(),
  );
}

/**
 * Interest-form submissions (proposal_interests, migration 0069 + variant from 0084), shown to staff on the
 * proposal page and on Hoje. The table holds personal data, so every read is scoped to the tenant.
 */
export interface ProposalInterestRow {
  id: string;
  proposal_id: string;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  company: string | null;
  message: string | null;
  variant: "A" | "B" | null;
  created_at: string;
}

/** Newest first. Returns [] on any error, including a migration that has not been applied. */
export async function getProposalInterests(
  sb: ReturnType<typeof supabaseAdmin>,
  tenantId: string,
  proposalId: string,
  limit = 50,
): Promise<ProposalInterestRow[]> {
  try {
    const { data, error } = await sb
      .from("proposal_interests" as "companies")
      .select("id, proposal_id, contact_name, contact_email, contact_phone, company, message, variant, created_at" as "id")
      .eq("tenant_id", tenantId)
      .eq("proposal_id", proposalId)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) return [];
    return ((data as unknown as ProposalInterestRow[] | null) ?? []).map((r) => ({
      ...r,
      variant: r.variant === "A" || r.variant === "B" ? r.variant : null,
    }));
  } catch {
    return [];
  }
}

/** What Hoje needs: no phone, email or message. */
export interface RecentProposalInterest {
  id: string;
  proposal_id: string;
  proposal_title: string | null;
  contact_name: string | null;
  company: string | null;
  created_at: string;
}

/** Recent submissions are listed on Hoje for this many days. */
export const HOJE_INTEREST_MAX_AGE_DAYS = 7;

export function hojeInterestsSince(now: Date = new Date()): string {
  const cutoff = new Date(now);
  cutoff.setDate(cutoff.getDate() - HOJE_INTEREST_MAX_AGE_DAYS);
  return cutoff.toISOString();
}

export async function getRecentProposalInterests(
  sb: ReturnType<typeof supabaseAdmin>,
  tenantId: string,
  sinceIso: string,
  limit = 8,
): Promise<{ rows: RecentProposalInterest[]; error: string | null }> {
  try {
    const { data, error } = await sb
      .from("proposal_interests" as "companies")
      .select("id, proposal_id, contact_name, company, created_at, proposals(title)" as "id")
      .eq("tenant_id", tenantId)
      .gte("created_at", sinceIso)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) return { rows: [], error: isMissingMigration(error) ? null : error.message };
    const raw = (data as unknown as Array<{
      id: string;
      proposal_id: string;
      contact_name: string | null;
      company: string | null;
      created_at: string;
      proposals?: { title?: string | null } | Array<{ title?: string | null }> | null;
    }> | null) ?? [];
    return {
      rows: raw.map((r) => {
        const p = Array.isArray(r.proposals) ? r.proposals[0] : r.proposals;
        return {
          id: r.id,
          proposal_id: r.proposal_id,
          proposal_title: p?.title ?? null,
          contact_name: r.contact_name,
          company: r.company,
          created_at: r.created_at,
        };
      }),
      error: null,
    };
  } catch (e) {
    return { rows: [], error: String(e) };
  }
}
