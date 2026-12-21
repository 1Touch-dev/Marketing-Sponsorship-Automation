import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { pushDeal } from "@/lib/pipedrive/adapter";
import { pushContext, person } from "@/lib/pipedrive/context";
import { isPipedriveConfigured } from "@/lib/pipedrive/client";
import { requirePermission } from "@/lib/auth/server-permission";
import { resolveClubContext } from "@/lib/tenants/club-context";
import { leaveActiveContractUnits } from "@/lib/inventory/proposal-units";
import { approveRevision } from "@/lib/proposals/revision-store";
import { loadFrozenRevisions, publicProposalLink } from "@/lib/proposals/frozen";

export const runtime = "nodejs";

/**
 * This is a direct status-set endpoint, separate from the proper approval
 * flow in app/api/proposals/[id]/approve (which also records an `approvals`
 * row). It can set status to "approved"/"sent"/"rejected" directly, so it
 * needs the same permission tier as that flow, not just edit_proposal.
 */
export async function PATCH(req: Request, ctx: { params: { id: string } }) {
  const auth = await requirePermission("approve_proposal");
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => ({})) as { status?: string };
  const validStatuses = ["draft", "under_review", "approved", "rejected", "sent", "revision_requested"];

  if (!body.status || !validStatuses.includes(body.status)) {
    return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  }

  const sb = supabaseAdmin();

  // Leaving active_contract releases the inventory units it held (Task 2);
  // becoming approved freezes the terms being approved (Task 3).
  const { data: current } = await sb.from("proposals").select("status").eq("id", ctx.params.id).eq("tenant_id", auth.user.tenant_id).maybeSingle();
  if (current && (current as { status: string }).status === "active_contract" && body.status !== "active_contract") {
    await leaveActiveContractUnits(sb, auth.user.tenant_id, ctx.params.id, body.status);
  }
  if (body.status === "approved") {
    const frozen = await approveRevision(sb, auth.user.tenant_id, ctx.params.id, { reason: "Approved via status change", userId: auth.user.id });
    if (!frozen.ok && frozen.skipped === "error") {
      return NextResponse.json({ error: `Could not freeze the approved terms: ${frozen.error ?? "unknown error"}` }, { status: 500 });
    }
  }

  const { data, error } = await sb
    .from("proposals")
    .update({ status: body.status, updated_at: new Date().toISOString() })
    .eq("id", ctx.params.id)
    .eq("tenant_id", auth.user.tenant_id)
    .select("id, status, title, share_token, company_id")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Sync to Pipedrive when proposal is marked as sent
  if (body.status === "sent" && data) {
    try {
      const { data: proposal } = await sb
        .from("proposals")
        .select("id, status, approved_revision_id, title, share_token, companies(company_name)")
        .eq("id", ctx.params.id)
        .eq("tenant_id", auth.user.tenant_id)
        .single();

      if (proposal) {
        const companyName = (Array.isArray(proposal.companies)
          ? (proposal.companies[0] as { company_name: string } | undefined)?.company_name
          : (proposal.companies as { company_name: string } | null)?.company_name) ?? "Unknown";
        const appUrl = process.env.APP_URL ?? "";
        const frozenMap = await loadFrozenRevisions(sb, auth.user.tenant_id, [
          proposal as { id: string; approved_revision_id?: string | null },
        ]);
        const proposalUrl = publicProposalLink(
          proposal as { status?: unknown; approved_revision_id?: string | null; share_token?: string | null },
          frozenMap.get(proposal.id),
          appUrl,
        );
        const tenant = await resolveClubContext(auth.user.tenant_id);
        const clubName = tenant.club_facts.short_name ?? tenant.club_facts.club_name;
        // by stored ID: the deal this proposal already has is updated, and a new one is created only if it has none
        if (isPipedriveConfigured()) {
          void pushDeal(pushContext(sb, auth.user.tenant_id, person(auth.user.email), "proposal_status", ctx.params.id), ctx.params.id, {
            status: "sent",
            title: `${companyName} × ${clubName} — ${proposal.title}`,
            proposalUrl: proposalUrl || undefined,
          }).catch(() => {});
        }
      }
    } catch {
      // non-fatal — Pipedrive sync failure should not block response
    }
  }

  return NextResponse.json(data);
}
