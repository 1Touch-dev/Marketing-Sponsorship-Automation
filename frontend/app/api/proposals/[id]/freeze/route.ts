import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/server-permission";
import { recordAudit } from "@/lib/audit/log";
import { userActor } from "@/lib/identity/actor";
import { approveRevision } from "@/lib/proposals/revision-store";
import { SPONSOR_VISIBLE_PROPOSAL_STATUSES } from "@/lib/portal/safe-view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/proposals/[id]/freeze
 * Freezes the current wording of a single approved proposal that has no frozen
 * revision yet, binding proposals.approved_revision_id so the public share link
 * can serve the frozen offer to sponsors.
 */
export async function POST(_req: Request, ctx: { params: { id: string } }) {
  const auth = await requirePermission("approve_proposal");
  if ("error" in auth) return auth.error;

  const sb = supabaseAdmin();
  const { data: proposal, error } = await sb
    .from("proposals")
    .select("id, status, approved_revision_id")
    .eq("id", ctx.params.id)
    .eq("tenant_id", auth.user.tenant_id)
    .maybeSingle();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!proposal) return NextResponse.json({ error: "Proposal not found" }, { status: 404 });

  const row = proposal as { id: string; status: string; approved_revision_id?: string | null };
  if (!(SPONSOR_VISIBLE_PROPOSAL_STATUSES as readonly string[]).includes(String(row.status))) {
    return NextResponse.json(
      { error: "Only an approved proposal can have its approved wording frozen" },
      { status: 409 },
    );
  }

  if (row.approved_revision_id) {
    return NextResponse.json({
      already_frozen: true,
      approved_revision_id: row.approved_revision_id,
    });
  }

  const r = await approveRevision(sb, auth.user.tenant_id, row.id, {
    reason: `Baseline frozen for the sponsor view by ${auth.user.email}`,
    userId: auth.user.id,
  });
  if (!r.ok) {
    const message = r.skipped === "error" ? (r.error ?? "Could not freeze wording") : r.skipped;
    return NextResponse.json({ error: message }, { status: 500 });
  }

  await recordAudit({
    actor: userActor(auth.user),
    entity_type: "proposal",
    entity_id: row.id,
    action: "proposal.baseline_frozen",
    metadata: {
      revision_id: r.revision.id,
      revision_number: r.revision.revision_number,
    },
  });

  return NextResponse.json({
    frozen: true,
    approved_revision_id: r.revision.id,
    revision_number: r.revision.revision_number,
  });
}
