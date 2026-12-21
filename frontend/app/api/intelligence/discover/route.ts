/**
 * POST /api/intelligence/discover
 * Runs autonomous competitor discovery using Apify + AI.
 * Supports background queuing for long-running jobs.
 */

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { discoverCompetitors } from "@/lib/intelligence/competitor-engine";
import { readIntelCache, writeIntelCache } from "@/lib/intelligence/cache";
import { enqueueJob } from "@/lib/jobs/queue";
import { recordAudit } from "@/lib/audit/log";
import { logger } from "@/lib/monitoring/logger";
import type { CompetitorDiscoveryResult } from "@/lib/intelligence/competitor-engine";
import { isUsableCachedDiscovery, shouldPersistDiscovery } from "@/lib/intelligence/discovery-persist";
import { requirePermission } from "@/lib/auth/server-permission";
import { resolveClubContext } from "@/lib/tenants/club-context";
import { userActor, type Actor } from "@/lib/identity/actor";

export const maxDuration = 90;
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = await requirePermission("run_intelligence");
  if ("error" in auth) return auth.error;

  const startTime = Date.now();
  try {
    const { company_id, force_refresh, background } = await req.json() as {
      company_id: string;
      force_refresh?: boolean;
      background?: boolean;
    };

    const sb = supabaseAdmin();
    const { data: company } = await sb.from("companies").select("*").eq("id", company_id).eq("tenant_id", auth.user.tenant_id).maybeSingle();
    if (!company) return NextResponse.json({ error: "Company not found" }, { status: 404 });

    // Cache check
    if (!force_refresh) {
      const cached = await readIntelCache<CompetitorDiscoveryResult>(company_id, "competitor_discovery");
      if (cached && isUsableCachedDiscovery(cached)) {
        return NextResponse.json({ success: true, from_cache: true, persisted: true, ...cached });
      }
    }

    // Background mode — queue and return immediately
    if (background) {
      const jobId = await enqueueJob("intelligence_scrape", { company_id, action: "competitor_discovery" });

      // Fire async (no await)
      void runDiscoveryAndPersist(userActor(auth.user), company as CompanyRow, null, auth.user.tenant_id);

      return NextResponse.json({
        success: true,
        queued: true,
        job_id: jobId,
        message: "Discovery queued — check back in 30-60 seconds",
      });
    }

    // Foreground mode — run now
    const result = await runDiscoveryAndPersist(userActor(auth.user), company as CompanyRow, null, auth.user.tenant_id);

    logger.info("Competitor discovery API completed", {
      company_id,
      competitors_found: result.competitors.length,
      persisted: result.persisted,
      duration_ms: Date.now() - startTime,
    });

    return NextResponse.json({ success: true, from_cache: false, ...result });
  } catch (err) {
    logger.apiError("/api/intelligence/discover", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Discovery failed" },
      { status: 500 }
    );
  }
}

async function runDiscoveryAndPersist(actor: Actor, company: CompanyRow, jobId: string | null, tenantId: string): Promise<CompetitorDiscoveryResult & { persisted: boolean }> {
  try {
    const tenant = await resolveClubContext(tenantId);
    const result = await discoverCompetitors({
      id: company.id,
      name: company.company_name,
      industry: company.industry,
      website: company.website,
      segment: company.segment,
      company_size: company.company_size,
      business_type: company.business_type,
      full_intelligence: company.full_intelligence as Record<string, unknown> | null,
    }, tenant);

    const persisted = shouldPersistDiscovery(result);
    if (persisted) {
      // Persist results
      await writeIntelCache(company.id, "competitor_discovery", result);

      // Update top-level fields for easy access
      const sb = supabaseAdmin();
      const { data: existing } = await sb.from("companies").select("full_intelligence").eq("id", company.id).eq("tenant_id", tenantId).maybeSingle();
      const currentIntel = (existing?.full_intelligence ?? {}) as Record<string, unknown>;

      await sb.from("companies").update({
        full_intelligence: {
          ...currentIntel,
          competitors: result.competitors,
          market_categories: result.market_categories,
          keyword_clusters: result.keyword_clusters,
          sponsorship_landscape: result.sponsorship_landscape,
          industry_graph: result.industry_graph,
          coritiba_positioning: result.coritiba_positioning,
          competitor_discovery: { data: result, cached_at: new Date().toISOString(), ttl_ms: 7 * 24 * 60 * 60 * 1000 },
          last_discovery_at: new Date().toISOString(),
          discovery_method: result.apify_used ? "apify+claude" : "claude_only",
        },
        intelligence_updated_at: new Date().toISOString(),
      }).eq("id", company.id).eq("tenant_id", tenantId);
    }

    await recordAudit({ actor,
      action: "company.competitor_discovery_completed",
      entity_type: "company",
      entity_id: company.id,
      metadata: {
        competitors_found: result.competitors.length,
        apify_used: result.apify_used,
        apify_error_kind: result.apify_error?.kind ?? null,
        persisted,
        queries_run: result.queries_executed,
      },
    });

    if (jobId) logger.info("Job completed", { job_id: jobId });
    return { ...result, persisted };
  } catch (err) {
    if (jobId) logger.error("Job failed", { job_id: jobId });
    throw err;
  }
}

type CompanyRow = {
  id: string;
  company_name: string;
  industry?: string | null;
  website?: string | null;
  segment?: string | null;
  company_size?: string | null;
  business_type?: string | null;
  full_intelligence?: unknown;
};
