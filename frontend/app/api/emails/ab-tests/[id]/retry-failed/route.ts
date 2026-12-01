import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/server-permission";
import { recordAudit } from "@/lib/audit/log";
import { userActor } from "@/lib/identity/actor";

export const runtime = "nodejs";

/**
 * POST — requeue failed assignments (reset attempt_count to 0 for exhausted).
 * Body optional: { wave?: "test" | "holdout" }
 */
export async function POST(req: Request, ctx: { params: { id: string } }) {
  const auth = await requirePermission("send_proposal");
  if ("error" in auth) return auth.error;

  const body = (await req.json().catch(() => ({}))) as { wave?: "test" | "holdout" };
  const sb = supabaseAdmin();
  const { data: test } = await sb
    .from("email_ab_tests")
    .select("id, status, winner_approved_at, test_approved_at")
    .eq("id", ctx.params.id)
    .eq("tenant_id", auth.user.tenant_id)
    .maybeSingle();
  if (!test) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (test.status === "completed") {
    return NextResponse.json({ error: "Test is completed" }, { status: 409 });
  }

  const now = new Date().toISOString();
  let q = sb
    .from("email_ab_assignments")
    .update({
      status: "queued",
      attempt_count: 0,
      claimed_at: null,
      skip_reason: null,
      updated_at: now,
    })
    .eq("ab_test_id", test.id)
    .eq("status", "failed");
  if (body.wave) q = q.eq("wave", body.wave);
  const { data: rows, error } = await q.select("id");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await recordAudit({
    actor: userActor(auth.user),
    entity_type: "email_ab_test",
    entity_id: test.id,
    action: "email_ab.retry_failed",
    metadata: { requeued: (rows ?? []).length, wave: body.wave ?? "all" },
  });

  return NextResponse.json({ data: { requeued: (rows ?? []).length } });
}
