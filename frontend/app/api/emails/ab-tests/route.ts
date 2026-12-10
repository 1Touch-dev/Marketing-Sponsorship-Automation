import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/server-permission";
import { recordAudit } from "@/lib/audit/log";
import { userActor } from "@/lib/identity/actor";
import { planAssignments } from "@/lib/email-ab/assign";
import { resolveAudience, summarizeSkipped } from "@/lib/email-ab/audience";
import { createSchema } from "@/lib/email-ab/create-schema";
import { unresolvedExcludingMergeTokens } from "@/lib/email-ab/merge";
import { normalizeAbKind, validateCampaignKindIds } from "@/lib/email-ab/kind";

export const runtime = "nodejs";

const LIST_COLS =
  "id, name, status, winner, percent_a, holdout_pct, kind, campaign_a_id, campaign_b_id, created_at, started_at, completed_at";

/** GET /api/emails/ab-tests — list tests for tenant (?kind=email|campaign) */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const kindParam = url.searchParams.get("kind");
  const kindFilter =
    kindParam === "campaign" || kindParam === "email" ? kindParam : null;

  const auth = await requirePermission("edit_proposal");
  if ("error" in auth) {
    const auth2 = await requirePermission("send_proposal");
    if ("error" in auth2) return auth.error;
    const sb = supabaseAdmin();
    let q = sb
      .from("email_ab_tests")
      .select(LIST_COLS)
      .eq("tenant_id", auth2.user.tenant_id)
      .order("created_at", { ascending: false })
      .limit(100);
    if (kindFilter) q = q.eq("kind", kindFilter);
    const { data } = await q;
    return NextResponse.json({ data: data ?? [] });
  }
  const sb = supabaseAdmin();
  let q = sb
    .from("email_ab_tests")
    .select(LIST_COLS)
    .eq("tenant_id", auth.user.tenant_id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (kindFilter) q = q.eq("kind", kindFilter);
  const { data } = await q;
  return NextResponse.json({ data: data ?? [] });
}

/** POST /api/emails/ab-tests — create test + assignments */
export async function POST(req: Request) {
  const auth = await requirePermission("edit_proposal");
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  }

  const kind = normalizeAbKind(parsed.data.kind);
  const campaignA = parsed.data.campaign_a_id ?? null;
  const campaignB = parsed.data.campaign_b_id ?? null;
  const kindErr = validateCampaignKindIds(kind, campaignA, campaignB);
  if (kindErr) {
    return NextResponse.json({ error: kindErr }, { status: 400 });
  }

  if (kind === "campaign") {
    const sbCheck = supabaseAdmin();
    const { data: camps, error: campErr } = await sbCheck
      .from("campaigns")
      .select("id")
      .eq("tenant_id", auth.user.tenant_id)
      .in("id", [campaignA!, campaignB!]);
    if (campErr) {
      return NextResponse.json({ error: campErr.message }, { status: 500 });
    }
    const ids = new Set((camps ?? []).map((c: { id: string }) => c.id));
    if (!ids.has(campaignA!) || !ids.has(campaignB!)) {
      return NextResponse.json(
        { error: "Both campaigns must belong to this tenant" },
        { status: 400 },
      );
    }
  }

  const unresolved = [
    ...unresolvedExcludingMergeTokens(parsed.data.subject_a),
    ...unresolvedExcludingMergeTokens(parsed.data.body_a),
    ...unresolvedExcludingMergeTokens(parsed.data.subject_b),
    ...unresolvedExcludingMergeTokens(parsed.data.body_b),
  ];
  if (unresolved.length > 0) {
    return NextResponse.json(
      {
        error: "Variants contain unresolved placeholders. Fix or use {{nome}}/[Nome] for first-name merge.",
        placeholders: unresolved,
      },
      { status: 400 },
    );
  }

  const sb = supabaseAdmin();

  // Resolve who is in the test BEFORE writing anything, so a bad audience leaves no orphan test.
  const audience = await resolveAudience(sb, auth.user.tenant_id, {
    company_ids: parsed.data.company_ids,
    contact_ids: parsed.data.contact_ids,
    recipients: parsed.data.recipients,
  });
  if (!audience.ok) {
    return NextResponse.json({ error: audience.error, skipped: audience.skipped }, { status: audience.status });
  }

  const percent_a = parsed.data.percent_a ?? 50;
  const holdout_pct = parsed.data.holdout_pct ?? 20;
  const now = new Date().toISOString();

  const { data: test, error: insErr } = await sb
    .from("email_ab_tests")
    .insert({
      tenant_id: auth.user.tenant_id,
      name: parsed.data.name,
      kind,
      campaign_a_id: kind === "campaign" ? campaignA : null,
      campaign_b_id: kind === "campaign" ? campaignB : null,
      subject_a: parsed.data.subject_a,
      body_a: parsed.data.body_a,
      subject_b: parsed.data.subject_b,
      body_b: parsed.data.body_b,
      percent_a,
      holdout_pct,
      primary_metric: "reply_rate",
      status: "draft",
      created_by: auth.user.email,
      created_at: now,
      updated_at: now,
    })
    .select("*")
    .single();

  if (insErr || !test) {
    return NextResponse.json({ error: insErr?.message ?? "Failed to create test" }, { status: 500 });
  }

  const plans = planAssignments({
    testId: test.id,
    recipients: audience.recipients,
    percentA: percent_a,
    holdoutPct: holdout_pct,
  });

  if (plans.length === 0) {
    await sb.from("email_ab_tests").delete().eq("id", test.id);
    return NextResponse.json({ error: "No valid recipients after dedupe" }, { status: 400 });
  }

  const rows = plans.map((p) => ({
    tenant_id: auth.user.tenant_id,
    ab_test_id: test.id,
    email: p.email,
    contact_id: p.contact_id,
    company_id: p.company_id,
    first_name: p.first_name ?? null,
    variant: p.variant,
    wave: p.wave,
    status: "queued",
    attempt_count: 0,
    created_at: now,
    updated_at: now,
  }));

  const { error: asgErr } = await sb.from("email_ab_assignments").insert(rows);
  if (asgErr) {
    await sb.from("email_ab_tests").delete().eq("id", test.id);
    return NextResponse.json({ error: asgErr.message }, { status: 500 });
  }

  await recordAudit({
    actor: userActor(auth.user),
    entity_type: "email_ab_test",
    entity_id: test.id,
    action: "email_ab.created",
    metadata: {
      kind,
      campaign_a_id: kind === "campaign" ? campaignA : null,
      campaign_b_id: kind === "campaign" ? campaignB : null,
      recipients: plans.length,
      percent_a,
      holdout_pct,
      test_wave: plans.filter((p) => p.wave === "test").length,
      holdout: plans.filter((p) => p.wave === "holdout").length,
      company_picks: parsed.data.company_ids?.length ?? 0,
      contact_picks: parsed.data.contact_ids?.length ?? 0,
      pasted: parsed.data.recipients?.length ?? 0,
      skipped: summarizeSkipped(audience.skipped),
    },
  });

  return NextResponse.json(
    { data: test, assignment_count: plans.length, skipped: audience.skipped },
    { status: 201 },
  );
}
