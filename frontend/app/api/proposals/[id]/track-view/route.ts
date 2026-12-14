import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { logCrmActivity } from "@/lib/pipedrive/adapter";
import { pushContext, service } from "@/lib/pipedrive/context";
import { isPipedriveConfigured } from "@/lib/pipedrive/client";
import { CORITIBA_TENANT_ID } from "@/lib/tenants/types";
import { resolveClubContext } from "@/lib/tenants/club-context";
import { externalActor } from "@/lib/identity/actor";
import { recordAudit } from "@/lib/audit/log";
import { logFingerprint } from "@/lib/identity/privacy";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { sharedProposalFor } from "@/lib/proposals/share-access";
import { getCurrentPlatformUser } from "@/lib/auth/server-permission";

/**
 * POST /api/proposals/[id]/track-view
 *
 * Two shapes, both POST (the update call arrives via navigator.sendBeacon,
 * which can only POST):
 *   - No body / no `view_id`: page-load call. Logs the audit/Pipedrive
 *     activity as before, and creates a new proposal_views row for this
 *     viewing session — returns { view_id } for the client to update later.
 *   - Body with `view_id`: page-unload call (Phase 5 — engagement
 *     analytics). Updates that same row with final time-on-page and max
 *     scroll depth. Never touches audit_logs/Pipedrive again — one
 *     activity per session, not one per beacon.
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const sb = supabaseAdmin();
  // Anyone can call this, and each call writes to a permanent log: slow a flood down.
  const rl = checkRateLimit(`track-view:${getClientIp(req)}:${params.id}`, { max: 30, windowMs: 60_000 });
  if (!rl.ok) return NextResponse.json({ error: rl.message }, { status: 429 });

  let body: {
    view_id?: string;
    time_on_page_seconds?: number;
    max_scroll_pct?: number;
  } = {};
  try {
    body = await req.json();
  } catch {
    // Initial page-load call sends no body — fine.
  }

  if (body.view_id) {
    await sb
      .from("proposal_views" as "companies")
      .update({
        time_on_page_seconds:
          typeof body.time_on_page_seconds === "number" ? Math.max(0, Math.round(body.time_on_page_seconds)) : null,
        max_scroll_pct:
          typeof body.max_scroll_pct === "number" ? Math.max(0, Math.min(100, Math.round(body.max_scroll_pct))) : null,
      } as never)
      .eq("id", body.view_id)
      // only a view of THIS proposal can be updated through it
      .eq("proposal_id" as "id", params.id as unknown as string);
    return NextResponse.json({ ok: true });
  }

  // Logged-in staff previewing a share link must not count as a sponsor view (no row, no CRM activity).
  const staff = await getCurrentPlatformUser();
  if (staff) return NextResponse.json({ ok: true, view_id: null });

  const { searchParams } = new URL(req.url);
  const token = searchParams.get("token") ?? "";
  const rawVariant = searchParams.get("variant") ?? "A";
  if (rawVariant !== "A" && rawVariant !== "B") {
    return NextResponse.json({ error: "variant must be A or B" }, { status: 400 });
  }
  const variant = rawVariant;
  const visitorKey = searchParams.get("visitor_key") || null;

  // Public, unauthenticated route (a sponsor viewing the share link): the share token is the credential. A view with a
  // wrong or missing token is quietly ignored, so a guessed proposal id writes nothing to the log or the CRM.
  const shared = await sharedProposalFor(sb, params.id, token);
  if (!shared) return NextResponse.json({ ok: true, view_id: null });
  const tenantId = shared.tenant_id ?? CORITIBA_TENANT_ID;

  // The share token works as a password for the proposal, so the log keeps a fingerprint of it, not the token.
  await recordAudit({
    actor: externalActor("proposal viewer", `share:${logFingerprint(token)}`),
    tenant_id: tenantId,
    action: "proposal.view",
    entity_type: "proposal",
    entity_id: params.id,
    metadata: { token_fingerprint: logFingerprint(token), variant, user_agent: req.headers.get("user-agent"), timestamp: new Date().toISOString() },
  });

  // Per-visitor identified engagement (2026-09-17) — if this browser has
  // already identified itself on a prior visit to this same proposal (via
  // the lead-interest form, which backfills visitor_name/email onto past
  // rows sharing this visitor_key), carry that identity forward onto this
  // new session too, so repeat visits from a known sponsor stay attributed
  // without asking them to re-submit the form.
  type CarriedIdentity = { visitor_name: string | null; visitor_email: string | null; visitor_company: string | null };
  let carriedIdentity: CarriedIdentity | null = null;
  if (visitorKey) {
    const { data: priorIdentified } = await sb
      .from("proposal_views" as "companies")
      .select("visitor_name, visitor_email, visitor_company" as "id")
      .eq("proposal_id", params.id)
      .eq("visitor_key" as "id", visitorKey as unknown as string)
      .not("visitor_email" as "id", "is", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    carriedIdentity = priorIdentified as unknown as CarriedIdentity | null;
  }

  const { data: viewRow } = await sb
    .from("proposal_views" as "companies")
    .insert({
      tenant_id: tenantId,
      proposal_id: params.id,
      variant,
      user_agent: req.headers.get("user-agent"),
      visitor_key: visitorKey,
      visitor_name: carriedIdentity?.visitor_name ?? null,
      visitor_email: carriedIdentity?.visitor_email ?? null,
      visitor_company: carriedIdentity?.visitor_company ?? null,
    } as never)
    .select("id")
    .maybeSingle();

  // Sync to Pipedrive as activity
  // A sponsor opened the proposal: a note on its deal, found by the stored link (nothing is matched by title).
  if (isPipedriveConfigured()) {
    void logCrmActivity(pushContext(sb, tenantId, service("sponsor-view"), "sponsor_view", params.id), params.id, {
      subject: "Proposta visualizada",
      note: `Sponsor viewed proposal at ${new Date().toISOString()}`,
    }).catch(() => {});
  }

  return NextResponse.json({ ok: true, view_id: (viewRow as unknown as { id: string } | null)?.id ?? null });
}
