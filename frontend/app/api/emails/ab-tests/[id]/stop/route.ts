import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/server-permission";
import { recordAudit } from "@/lib/audit/log";
import { userActor } from "@/lib/identity/actor";
import { assertCanStop } from "@/lib/email-ab/guards";

export const runtime = "nodejs";

/** POST — stop mid-batch: flag stop first, then cancel queued. Never overwrite completed. */
export async function POST(_req: Request, ctx: { params: { id: string } }) {
  const auth = await requirePermission("send_proposal");
  if ("error" in auth) return auth.error;

  const sb = supabaseAdmin();
  const now = new Date().toISOString();
  const { data: test } = await sb
    .from("email_ab_tests")
    .select("id, status")
    .eq("id", ctx.params.id)
    .eq("tenant_id", auth.user.tenant_id)
    .maybeSingle();
  if (!test) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const canStop = assertCanStop(test);
  if (!canStop.ok) {
    return NextResponse.json({ error: canStop.error, code: canStop.code }, { status: canStop.status });
  }

  // Race: set stop flag first so in-flight batch exits between items.
  const { data: flagged } = await sb
    .from("email_ab_tests")
    .update({
      stop_requested_at: now,
      updated_at: now,
    })
    .eq("id", test.id)
    .neq("status", "completed")
    .select("id")
    .maybeSingle();
  if (!flagged) {
    return NextResponse.json(
      { error: "Test is already completed; cannot stop.", code: "already_completed" },
      { status: 409 },
    );
  }

  await sb
    .from("email_ab_tests")
    .update({
      status: "stopped",
      stopped_at: now,
      updated_at: now,
    })
    .eq("id", test.id)
    .neq("status", "completed");

  const { data: cancelled } = await sb
    .from("email_ab_assignments")
    .update({ status: "cancelled", updated_at: now })
    .eq("ab_test_id", test.id)
    .eq("status", "queued")
    .select("id");

  await recordAudit({
    actor: userActor(auth.user),
    entity_type: "email_ab_test",
    entity_id: test.id,
    action: "email_ab.stopped",
    metadata: { cancelled: (cancelled ?? []).length },
  });

  return NextResponse.json({
    data: { stopped: true, cancelled: (cancelled ?? []).length },
  });
}
