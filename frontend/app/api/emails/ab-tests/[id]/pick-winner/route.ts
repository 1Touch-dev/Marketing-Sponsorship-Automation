import { NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/server-permission";
import { recordAudit } from "@/lib/audit/log";
import { userActor } from "@/lib/identity/actor";
import { assertCanPickWinner, assertTestWaveTerminalForWinner } from "@/lib/email-ab/guards";

export const runtime = "nodejs";

const schema = z.object({
  winner: z.enum(["A", "B"]),
});

/** POST — human picks winner only after test wave is terminal; locked after winner_approved. */
export async function POST(req: Request, ctx: { params: { id: string } }) {
  const auth = await requirePermission("send_proposal");
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "winner must be A or B" }, { status: 400 });
  }

  const sb = supabaseAdmin();
  const { data: test } = await sb
    .from("email_ab_tests")
    .select("id, status, winner_approved_at")
    .eq("id", ctx.params.id)
    .eq("tenant_id", auth.user.tenant_id)
    .maybeSingle();
  if (!test) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const locked = assertCanPickWinner(test);
  if (!locked.ok) {
    return NextResponse.json({ error: locked.error, code: locked.code }, { status: locked.status });
  }

  const { data: testWave } = await sb
    .from("email_ab_assignments")
    .select("id, status")
    .eq("ab_test_id", test.id)
    .eq("wave", "test");

  const rows = testWave ?? [];
  const terminal = assertTestWaveTerminalForWinner(rows);
  if (!terminal.ok) {
    return NextResponse.json(
      { error: terminal.error, code: terminal.code, remaining: terminal.remaining },
      { status: terminal.status },
    );
  }

  const now = new Date().toISOString();
  const { data: updated, error } = await sb
    .from("email_ab_tests")
    .update({
      winner: parsed.data.winner,
      status: "winner_selected",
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
    action: "email_ab.winner_picked",
    metadata: { winner: parsed.data.winner },
  });

  return NextResponse.json({ data: updated });
}
