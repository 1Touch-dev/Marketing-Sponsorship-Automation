import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/server-permission";
import { recordAudit } from "@/lib/audit/log";
import { userActor } from "@/lib/identity/actor";
import { gateBatch } from "@/lib/batch/gate";
import { runWaveBatch, WAVE_BATCH_SIZE } from "@/lib/email-ab/wave";
import { resolveAppUrl } from "@/lib/url";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 300;

/** POST — send next batch of test-wave assignments. Requires test_approved (or running). */
export async function POST(req: Request, ctx: { params: { id: string } }) {
  const auth = await requirePermission("send_proposal");
  if ("error" in auth) return auth.error;

  const ip = getClientIp(req);
  const rl = checkRateLimit(`email-ab-send:${ip}`, { max: 30, windowMs: 60_000 });
  if (!rl.ok) return NextResponse.json({ error: rl.message }, { status: 429 });

  const sb = supabaseAdmin();
  const { data: test } = await sb
    .from("email_ab_tests")
    .select("*")
    .eq("id", ctx.params.id)
    .eq("tenant_id", auth.user.tenant_id)
    .maybeSingle();
  if (!test) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (!test.test_approved_at) {
    return NextResponse.json(
      { error: "Test wave is not approved. Approve it first.", code: "unapproved" },
      { status: 409 },
    );
  }
  if (test.stop_requested_at && test.status === "stopped") {
    return NextResponse.json(
      { error: "Test was stopped. Re-approve the test wave to resume.", code: "stopped" },
      { status: 409 },
    );
  }
  if (!["test_approved", "sending", "running"].includes(test.status)) {
    return NextResponse.json(
      { error: `Cannot send test wave from status "${test.status}"` },
      { status: 409 },
    );
  }

  const { count: queued } = await sb
    .from("email_ab_assignments")
    .select("id", { count: "exact", head: true })
    .eq("ab_test_id", test.id)
    .eq("wave", "test")
    .eq("status", "queued");
  const items = Math.min(queued ?? 0, WAVE_BATCH_SIZE);
  if (items < 1) {
    return NextResponse.json({ error: "No queued test-wave recipients", data: { remaining_queued: 0 } }, { status: 409 });
  }

  const gate = await gateBatch(sb, auth.user.tenant_id, auth.user.email, {
    kind: "outreach_run",
    items,
  });
  if (!gate.ok) {
    return NextResponse.json({ error: gate.error ?? "Batch refused", decision: gate.decision }, { status: gate.status ?? 409 });
  }

  const summary = await runWaveBatch({
    sb,
    tenantId: auth.user.tenant_id,
    testId: test.id,
    wave: "test",
    actor: userActor(auth.user),
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    appUrl: resolveAppUrl(req),
    limit: items,
  });

  await recordAudit({
    actor: userActor(auth.user),
    entity_type: "email_ab_test",
    entity_id: test.id,
    action: "email_ab.sent",
    metadata: { wave: "test", ...summary },
  });

  return NextResponse.json({ data: summary });
}
