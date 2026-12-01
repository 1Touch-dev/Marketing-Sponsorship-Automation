import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/server-permission";
import { recordAudit } from "@/lib/audit/log";
import { userActor } from "@/lib/identity/actor";

export const runtime = "nodejs";

/** POST — first human approval (test wave). Requires send_proposal. */
export async function POST(_req: Request, ctx: { params: { id: string } }) {
  const auth = await requirePermission("send_proposal");
  if ("error" in auth) return auth.error;

  const sb = supabaseAdmin();
  const { data: test } = await sb
    .from("email_ab_tests")
    .select("id, status")
    .eq("id", ctx.params.id)
    .eq("tenant_id", auth.user.tenant_id)
    .maybeSingle();
  if (!test) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!["draft", "stopped"].includes(test.status)) {
    return NextResponse.json(
      { error: `Cannot approve test wave from status "${test.status}"` },
      { status: 409 },
    );
  }

  const now = new Date().toISOString();
  // Resume after stop: re-queue cancelled test-wave rows that never sent.
  await sb
    .from("email_ab_assignments")
    .update({ status: "queued", updated_at: now })
    .eq("ab_test_id", test.id)
    .eq("wave", "test")
    .eq("status", "cancelled");

  const { data: updated, error } = await sb
    .from("email_ab_tests")
    .update({
      status: "test_approved",
      test_approved_at: now,
      test_approved_by: auth.user.email,
      stop_requested_at: null,
      updated_at: now,
    })
    .eq("id", test.id)
    .select("*")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await recordAudit({
    actor: userActor(auth.user),
    entity_type: "email_ab_test",
    entity_id: test.id,
    action: "email_ab.approved",
    metadata: { wave: "test" },
  });

  return NextResponse.json({ data: updated });
}
