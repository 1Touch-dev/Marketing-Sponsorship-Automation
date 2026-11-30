import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/server-permission";
import { loadTestDetail } from "@/lib/email-ab/store";

export const runtime = "nodejs";

async function authRead() {
  const a = await requirePermission("edit_proposal");
  if (!("error" in a)) return a;
  return requirePermission("send_proposal");
}

/** GET /api/emails/ab-tests/:id */
export async function GET(_req: Request, ctx: { params: { id: string } }) {
  const auth = await authRead();
  if ("error" in auth) return auth.error;

  const detail = await loadTestDetail(supabaseAdmin(), auth.user.tenant_id, ctx.params.id);
  if (!detail) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ data: detail });
}
