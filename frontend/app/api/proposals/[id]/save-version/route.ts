import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/server-permission";
import { userActor } from "@/lib/identity/actor";
import { recordAudit } from "@/lib/audit/log";
import { manualSnapshotRow } from "@/lib/proposals/manual-snapshot";

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requirePermission("edit_proposal");
  if ("error" in auth) return auth.error;

  const sb = supabaseAdmin();
  const body = await req.json().catch(() => ({}));
  const reason = body.reason ?? "Manual save";

  // Get current proposal
  const { data: proposal } = await sb
    .from("proposals")
    .select("*")
    .eq("id", params.id)
    .eq("tenant_id", auth.user.tenant_id)
    .single();

  if (!proposal) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Snapshot the proposal as the next version (see lib/proposals/manual-snapshot.ts), then move the proposal to it
  const snapshot = manualSnapshotRow(proposal, auth.user.tenant_id, reason);
  const { error } = await sb.from("proposal_versions").insert(snapshot);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const { error: bumpError } = await sb
    .from("proposals")
    .update({ version: snapshot.version, updated_at: new Date().toISOString() })
    .eq("id", params.id)
    .eq("tenant_id", auth.user.tenant_id);
  if (bumpError) return NextResponse.json({ error: bumpError.message }, { status: 500 });

  // Log to audit
  await recordAudit({
    actor: userActor(auth.user),
    tenant_id: auth.user.tenant_id,
    action: "proposal.version_saved",
    entity_type: "proposal",
    entity_id: params.id,
    metadata: { version: snapshot.version, reason },
  });

  return NextResponse.json({ ok: true, newVersion: snapshot.version });
}
