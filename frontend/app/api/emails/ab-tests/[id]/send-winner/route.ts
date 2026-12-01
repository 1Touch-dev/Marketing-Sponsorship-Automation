import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/server-permission";
import { recordAudit } from "@/lib/audit/log";
import { userActor } from "@/lib/identity/actor";
import { gateBatch, loadLimits } from "@/lib/batch/gate";
import { runWaveAll, runWaveBatch, WAVE_BATCH_SIZE } from "@/lib/email-ab/wave";
import { assertWinnerWaveSendable } from "@/lib/email-ab/guards";
import { resolveAppUrl } from "@/lib/url";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 300;

/** POST — send holdout batch, or capped "all remaining" when ?all=1 / { all: true }. */
export async function POST(req: Request, ctx: { params: { id: string } }) {
  const auth = await requirePermission("send_proposal");
  if ("error" in auth) return auth.error;

  const ip = getClientIp(req);
  const rl = checkRateLimit(`email-ab-send:${ip}`, { max: 30, windowMs: 60_000 });
  if (!rl.ok) return NextResponse.json({ error: rl.message }, { status: 429 });

  const url = new URL(req.url);
  const body = (await req.json().catch(() => ({}))) as { all?: boolean };
  const sendAll = body.all === true || url.searchParams.get("all") === "1";

  const sb = supabaseAdmin();
  const { data: test } = await sb
    .from("email_ab_tests")
    .select("*")
    .eq("id", ctx.params.id)
    .eq("tenant_id", auth.user.tenant_id)
    .maybeSingle();
  if (!test) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const gateSend = assertWinnerWaveSendable(test);
  if (!gateSend.ok) {
    return NextResponse.json({ error: gateSend.error, code: gateSend.code }, { status: gateSend.status });
  }

  const { count: queued } = await sb
    .from("email_ab_assignments")
    .select("id", { count: "exact", head: true })
    .eq("ab_test_id", test.id)
    .eq("wave", "holdout")
    .eq("status", "queued");
  const queuedN = queued ?? 0;
  if (queuedN < 1) {
    return NextResponse.json({ error: "No queued holdout recipients", data: { remaining_queued: 0 } }, { status: 409 });
  }

  const limits = await loadLimits(sb, auth.user.tenant_id);
  if (!limits.ok) {
    return NextResponse.json({ error: limits.error }, { status: limits.status });
  }
  const maxReview = limits.value.max_review_batch;
  const gateItems = sendAll
    ? Math.min(queuedN, maxReview)
    : Math.min(queuedN, WAVE_BATCH_SIZE, maxReview);

  const gate = await gateBatch(sb, auth.user.tenant_id, auth.user.email, {
    kind: "outreach_run",
    items: gateItems,
  });
  if (!gate.ok) {
    return NextResponse.json({ error: gate.error ?? "Batch refused", decision: gate.decision }, { status: gate.status ?? 409 });
  }

  const base = {
    sb,
    tenantId: auth.user.tenant_id,
    testId: test.id,
    wave: "holdout" as const,
    actor: userActor(auth.user),
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    appUrl: resolveAppUrl(req),
  };

  const summary = sendAll
    ? await runWaveAll({ ...base, limit: WAVE_BATCH_SIZE, maxSend: gateItems })
    : await runWaveBatch({ ...base, limit: gateItems });

  await recordAudit({
    actor: userActor(auth.user),
    entity_type: "email_ab_test",
    entity_id: test.id,
    action: "email_ab.winner_sent",
    metadata: { wave: "holdout", winner: test.winner, all: sendAll, cap: gateItems, ...summary },
  });

  return NextResponse.json({ data: { ...summary, cap: gateItems } });
}
