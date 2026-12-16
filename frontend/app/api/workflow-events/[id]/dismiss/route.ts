import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/server-permission";
import { recordAudit } from "@/lib/audit/log";
import { userActor } from "@/lib/identity/actor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/workflow-events/[id]/dismiss
 * Mark a failed workflow as completed (dismissed from Hoje). Tenant-scoped.
 */
export async function POST(_req: Request, ctx: { params: { id: string } }) {
  const auth = await requirePermission("edit_proposal");
  if ("error" in auth) return auth.error;

  const sb = supabaseAdmin();
  const { data: row } = await sb
    .from("workflow_events")
    .select("id, status, metadata, tenant_id")
    .eq("id", ctx.params.id)
    .eq("tenant_id", auth.user.tenant_id)
    .maybeSingle();

  if (!row) return NextResponse.json({ error: "Workflow event not found" }, { status: 404 });
  if (row.status !== "failed") {
    return NextResponse.json({ error: "Only failed workflows can be dismissed" }, { status: 400 });
  }

  const prevMeta =
    row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
      ? (row.metadata as Record<string, unknown>)
      : {};
  const dismissedAt = new Date().toISOString();
  const metadata = {
    ...prevMeta,
    dismissed: true,
    dismissed_at: dismissedAt,
    resolution: "Dismissed from Hoje",
  };

  const { error } = await sb
    .from("workflow_events")
    .update({ status: "completed", metadata })
    .eq("id", row.id)
    .eq("tenant_id", auth.user.tenant_id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await recordAudit({
    actor: userActor(auth.user),
    entity_type: "workflow_event",
    entity_id: row.id,
    action: "workflow_event.dismissed",
    metadata: { dismissed_at: dismissedAt },
  });

  return NextResponse.json({ success: true, id: row.id });
}
