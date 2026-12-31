import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { proposalUpdateSchema } from "@/lib/validators";
import { recordAudit } from "@/lib/audit/log";
import type { ProposalContent } from "@/types/database";
import { requirePermission } from "@/lib/auth/server-permission";
import { resolveTenantId } from "@/lib/tenants/current";
import { approveRevision } from "@/lib/proposals/revision-store";
import { invalidateIfDrifted } from "@/lib/proposals/approval-guard";
import { userActor } from "@/lib/identity/actor";
import { deleteRecord, readDeleteOptions } from "@/lib/records/tombstones";

export const runtime = "nodejs";

function renderMarkdown(content: ProposalContent): string {
  const lines: string[] = [];
  if (content.title) lines.push(`# ${content.title}`, "");
  if (content.executive_summary) lines.push("## Executive summary", content.executive_summary, "");
  if (content.campaign_rationale) lines.push("## Campaign rationale", content.campaign_rationale, "");
  if (content.sponsorship_value) lines.push("## Sponsorship value", content.sponsorship_value, "");
  if (content.activation_plan) lines.push("## Activation plan", content.activation_plan, "");
  if (content.deliverables?.length) lines.push("## Deliverables", ...content.deliverables.map((d) => `- ${d}`), "");
  if (content.investment_note) lines.push("## Investment", content.investment_note, "");
  if (content.cta) lines.push("## Call to action", content.cta, "");
  return lines.join("\n");
}

export async function PATCH(req: Request, ctx: { params: { id: string } }) {
  const auth = await requirePermission("edit_proposal");
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = proposalUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload", issues: parsed.error.issues }, { status: 400 });
  }

  const sb = supabaseAdmin();
  const { data: existing, error: getErr } = await sb
    .from("proposals")
    .select("*")
    .eq("id", ctx.params.id)
    .eq("tenant_id", auth.user.tenant_id)
    .single();
  if (getErr || !existing) return NextResponse.json({ error: "Proposal not found" }, { status: 404 });

  // A signed contract's terms are what the sponsor agreed to; they are not edited in place.
  if (existing.status === "active_contract") {
    return NextResponse.json(
      { error: "This proposal is an active contract and its terms cannot be edited. Create an amendment instead.", code: "contract_active" },
      { status: 409 },
    );
  }

  // An approval from before revisions existed has no baseline to compare an
  // edit against, so freeze the pre-edit state first.
  const wasApproved = existing.status === "approved" || existing.status === "sent";
  if (wasApproved && !(existing as Record<string, unknown>).approved_revision_id) {
    await approveRevision(sb, auth.user.tenant_id, existing.id, { reason: "Baseline frozen before edit", userId: auth.user.id });
  }

  const nextVersion = existing.version + 1;
  const mergedContent: ProposalContent = {
    ...(existing.content as ProposalContent),
    ...(parsed.data.content ?? {}),
  };
  const updated: Record<string, unknown> = {
    title: parsed.data.title ?? existing.title,
    content: mergedContent,
    content_md: renderMarkdown(mergedContent),
    version: nextVersion,
    // An approved or sent proposal keeps its status here (the approval guard handles a changed wording),
    // and a draft stays a draft until someone submits it for review.
    status:
      existing.status === "approved" || existing.status === "sent" || existing.status === "draft"
        ? existing.status
        : "under_review",
  };
  if ("ab_test_config" in parsed.data) {
    updated.ab_test_config = parsed.data.ab_test_config ?? null;
  }
  // undefined = not sent (leave column alone); null/"" already normalized to null by schema
  if ("meeting_link" in parsed.data && parsed.data.meeting_link !== undefined) {
    updated.meeting_link = parsed.data.meeting_link;
  }

  const { data: saved, error: updErr } = await sb
    .from("proposals")
    .update(updated)
    .eq("id", existing.id)
    .select("*")
    .single();
  if (updErr || !saved) return NextResponse.json({ error: updErr?.message ?? "Update failed" }, { status: 500 });

  await sb.from("proposal_versions").insert({
    tenant_id: auth.user.tenant_id,
    proposal_id: saved.id,
    version: nextVersion,
    content: mergedContent,
    content_md: updated.content_md,
    edit_reason: parsed.data.edit_reason ?? "Manual edit",
  });

  await recordAudit({ actor: userActor(auth.user),
    entity_type: "proposal",
    entity_id: saved.id,
    action: "proposal.edited",
    metadata: { version: nextVersion, reason: parsed.data.edit_reason ?? null },
  });

  // If the edit changed the approved terms, the approval no longer applies.
  let result = saved;
  if (wasApproved) {
    const inv = await invalidateIfDrifted(sb, auth.user.tenant_id, saved.id, { id: auth.user.id, email: auth.user.email }, "Proposal content edited after approval");
    if (inv.invalidated) result = { ...saved, status: "under_review" };
  }

  return NextResponse.json({ data: result, approval_invalidated: result !== saved });
}

export async function DELETE(req: Request, ctx: { params: { id: string } }) {
  const auth = await requirePermission("delete_proposal");
  if ("error" in auth) return auth.error;

  const opts = await readDeleteOptions(req);
  const res = await deleteRecord(supabaseAdmin(), { table: "proposals", id: ctx.params.id, tenantId: auth.user.tenant_id, actor: userActor(auth.user), ...opts });
  if (!res.ok) return NextResponse.json({ error: res.error, blockers: res.blockers ?? [] }, { status: res.status });
  await recordAudit({ actor: userActor(auth.user), entity_type: "proposal", entity_id: ctx.params.id, action: "proposal.deleted", metadata: { reason: opts.reason, dependents: res.dependents } });
  return NextResponse.json({ ok: true });
}
