import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/server-permission";
import { recordAudit } from "@/lib/audit/log";
import { recordMessageEventSafe } from "@/lib/messaging/store";
import { userActor } from "@/lib/identity/actor";
import { setEmailApprovalStatus } from "@/lib/emails/status";

export const runtime = "nodejs";

export async function PATCH(req: Request, ctx: { params: { id: string } }) {
  const auth = await requirePermission("approve_proposal");
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const { status } = body as { status?: string };

  if (status !== "approved" && status !== "rejected") {
    return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  }

  const sb = supabaseAdmin();
  const res = await setEmailApprovalStatus(sb, {
    tenantId: auth.user.tenant_id,
    emailId: ctx.params.id,
    decision: status,
  });
  if (!res.ok) {
    return NextResponse.json(
      res.code ? { error: res.error, code: res.code } : { error: res.error },
      { status: res.status },
    );
  }

  if (status === "approved") {
    await recordMessageEventSafe(sb, auth.user.tenant_id, ctx.params.id, {
      event_type: "content_approved", source: "platform", actor_user_id: auth.user.id, actor_email: auth.user.email,
    });
  }

  await recordAudit({ actor: userActor(auth.user),
    entity_type: "email",
    entity_id: ctx.params.id,
    action: status === "approved" ? "email.approved" : "email.rejected",
    performed_by: auth.user.id,
    actor_email: auth.user.email,
  });

  return NextResponse.json({ data: res.data });
}
