import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { recordAudit } from "@/lib/audit/log";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { startWorkflow, completeWorkflow, failWorkflow } from "@/lib/workflow-events";
import { logEmailToPipedrive } from "@/lib/pipedrive/email";
import { pushContext, person } from "@/lib/pipedrive/context";
import { requirePermission } from "@/lib/auth/server-permission";
import { gmailClientFromTokens, createGmailDraft, sendGmailDraft } from "@/lib/gmail/client";
import { decryptSecret } from "@/lib/security/secret-crypto";
import { serverEnv } from "@/lib/env";
import { loadDelivery, recordMessageEventSafe } from "@/lib/messaging/store";
import { userActor, type Actor } from "@/lib/identity/actor";
import { idempotent } from "@/lib/idempotency";
import { reservedRecipientBlock } from "@/lib/email/reserved-recipient";
import { resolveAppUrl } from "@/lib/url";
import {
  sendApprovedEmail,
  sendApprovedResultToResponse,
  type EmailSendRow,
} from "@/lib/mail/send-approved";
import {
  commitDraftApprovalUpdate,
  emailApprovalConflict,
  isDeliveredEmailStatus,
} from "@/lib/emails/status";
import { checkEmailPublicProposalLinks } from "@/lib/proposals/frozen";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * Delivers a real, clearly-labeled test copy of this email via Gmail to a
 * manually-chosen address. Deliberately never touches the real email row's
 * status/sent_at/Pipedrive record — a test send must not be indistinguishable
 * from (or a substitute for) the real approve/send flow below.
 */
async function sendTestCopy(
  actor: Actor,
  sb: ReturnType<typeof supabaseAdmin>,
  tenantId: string,
  email: Record<string, unknown>,
  testRecipient: string,
): Promise<NextResponse> {
  const env = serverEnv();
  const senderEmail = env.DEFAULT_FROM_EMAIL;
  if (!senderEmail) {
    return NextResponse.json({ error: "DEFAULT_FROM_EMAIL not configured — cannot send a real test email." }, { status: 412 });
  }

  const { data: user } = await sb
    .from("users")
    .select("metadata")
    .eq("email", senderEmail)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  const tokens = (user?.metadata as Record<string, unknown> | undefined)?.gmail_tokens as
    | { access_token?: string; refresh_token?: string; expiry_date?: number }
    | undefined;
  if (!tokens?.refresh_token) {
    return NextResponse.json(
      { error: "Gmail not connected — cannot send a real test email. Connect Gmail in Settings first." },
      { status: 412 },
    );
  }

  try {
    const gmail = gmailClientFromTokens({
      access_token: tokens.access_token ? decryptSecret(tokens.access_token) : undefined,
      refresh_token: tokens.refresh_token ? decryptSecret(tokens.refresh_token) : undefined,
      expiry_date: tokens.expiry_date,
    });

    const draft = await createGmailDraft(gmail, {
      from: senderEmail,
      to: testRecipient,
      subject: `[TEST] ${String(email.subject ?? "")}`,
      bodyText: String(email.body_text ?? ""),
      bodyHtml: email.body_html ? String(email.body_html) : undefined,
    });
    if (!draft.id) throw new Error("Gmail did not return a draft id");
    await sendGmailDraft(gmail, draft.id);

    await recordAudit({ actor,
      entity_type: "email",
      entity_id: String(email.id),
      action: "email.test_sent",
      metadata: { test_recipient: testRecipient },
    });

    return NextResponse.json({ success: true, test_recipient: testRecipient });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: `Test send failed: ${message}` }, { status: 500 });
  }
}

/**
 * POST /api/emails/:id/send
 * Body: { mode?: "draft" | "send", test_only?: boolean, test_recipient?: string }
 *
 * "draft" = mark email as approved in DB + log activity to Pipedrive as scheduled (done:0)
 * "send"  = deliver via Amazon SES via shared sendApprovedEmail —
 *           only allowed once the email is already in "approved" status.
 * test_only=true bypasses both of the above entirely — see sendTestCopy() (Gmail).
 */
async function postHandler(req: Request, ctx: { params: { id: string } }) {
  const auth = await requirePermission("send_proposal");
  if ("error" in auth) return auth.error;

  const ip = getClientIp(req);
  const rl = checkRateLimit(`email-send:${ip}`, { max: 20, windowMs: 60_000 });
  if (!rl.ok) return NextResponse.json({ error: rl.message }, { status: 429 });

  const body = (await req.json().catch(() => ({}))) as {
    mode?: "draft" | "send";
    test_only?: boolean;
    test_recipient?: string;
  };
  const mode = body.mode === "send" ? "send" : "draft";

  const sb = supabaseAdmin();
  const { data: email, error: getErr } = await sb
    .from("emails")
    .select("*")
    .eq("id", ctx.params.id)
    .eq("tenant_id", auth.user.tenant_id)
    .single();
  if (getErr || !email) return NextResponse.json({ error: "Email not found" }, { status: 404 });

  if (body.test_only) {
    if (!body.test_recipient) {
      return NextResponse.json({ error: "test_recipient is required" }, { status: 400 });
    }
    const testBlocked = reservedRecipientBlock(body.test_recipient);
    if (testBlocked) {
      return NextResponse.json({ error: testBlocked.message, code: testBlocked.code }, { status: 409 });
    }
    return sendTestCopy(userActor(auth.user), sb, auth.user.tenant_id, email as Record<string, unknown>, body.test_recipient);
  }

  // Cancelled plan blocks approve and send alike (same as before extract).
  const { data: lastPlan } = await sb
    .from("agent_actions")
    .select("id, state")
    .eq("tenant_id", auth.user.tenant_id)
    .eq("effect", "send_email")
    .eq("target_id", email.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if ((lastPlan as { state?: string } | null)?.state === "cancelled") {
    return NextResponse.json({ error: "The plan to send this email was cancelled, so it cannot be approved or sent from here. Make a new send plan for it if it should still go out.", code: "plan_cancelled" }, { status: 409 });
  }

  const reserved = reservedRecipientBlock(String((email as { recipient?: string }).recipient ?? ""));
  if (reserved) {
    return NextResponse.json({ error: reserved.message, code: reserved.code }, { status: 409 });
  }

  if (isDeliveredEmailStatus(email.status)) {
    return NextResponse.json({ error: "Email already sent" }, { status: 409 });
  }

  // Approve path: content OK + Pipedrive note only (no SES).
  if (mode === "draft") {
    const initialStatus = String(email.status ?? "");
    const approvalConflict = emailApprovalConflict(initialStatus);
    if (approvalConflict) {
      return NextResponse.json(
        { error: approvalConflict.error, code: approvalConflict.code },
        { status: approvalConflict.status },
      );
    }

    const { hasUnresolvedVariables } = await import("@/lib/email/template-engine");
    const bodyToCheck = (email.body_html ?? "") + (email.body_text ?? "") + (email.subject ?? "");
    const unresolvedPlaceholders = hasUnresolvedVariables(bodyToCheck);
    if (unresolvedPlaceholders.length > 0) {
      return NextResponse.json(
        {
          error: "Email contains unresolved placeholders. Please fix before sending.",
          placeholders: unresolvedPlaceholders,
          hint: "Common fixes: select a sender profile, or ensure the proposal has a linked company with a contact name.",
        },
        { status: 400 },
      );
    }

    const linkGate = await checkEmailPublicProposalLinks(sb, auth.user.tenant_id, email);
    if (!linkGate.ok) {
      return NextResponse.json(
        { error: linkGate.error, code: linkGate.code },
        { status: linkGate.status },
      );
    }

    const eventId = await startWorkflow({
      workflow_name: "email.draft",
      entity_type: "email",
      entity_id: email.id,
      metadata: { mode },
    });

    let activity_id: number | null = null;
    let pdError: string | null = null;
    let updated: Record<string, unknown> | null = null;
    try {
      const pdResult = await logEmailToPipedrive(
        pushContext(sb, auth.user.tenant_id, person(auth.user.email), "email_logged", email.id),
        email.proposal_id ?? null,
        { subject: email.subject, bodyHtml: email.body_html ?? email.body_text ?? "" },
      );
      activity_id = pdResult.activity_id;
      pdError = pdResult.error ?? null;

      const commit = await commitDraftApprovalUpdate(sb, {
        tenantId: auth.user.tenant_id,
        emailId: email.id,
        expectedStatus: initialStatus,
        metadata: {
          ...(email.metadata as Record<string, unknown> ?? {}),
          pipedrive_activity_id: activity_id,
          pipedrive_error: pdError ?? null,
        },
      });
      if (!commit.ok) {
        if (eventId) await failWorkflow(eventId, commit.error);
        return NextResponse.json(
          commit.code ? { error: commit.error, code: commit.code } : { error: commit.error },
          { status: commit.status },
        );
      }
      updated = commit.data;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (eventId) await failWorkflow(eventId, message);
      return NextResponse.json({ error: message }, { status: 500 });
    }

    if (eventId) await completeWorkflow(eventId, { pipedrive_activity_id: activity_id, mode });
    await recordMessageEventSafe(sb, auth.user.tenant_id, email.id, {
      event_type: "content_approved", source: "platform", actor_user_id: auth.user.id, actor_email: auth.user.email,
    });
    const deliveryAfter = await loadDelivery(sb, auth.user.tenant_id, email.id);
    await recordAudit({
      actor: userActor(auth.user),
      entity_type: "email",
      entity_id: email.id,
      action: "email.draft_created",
      metadata: { recipient: email.recipient, pipedrive_activity_id: activity_id, pipedrive_error: pdError ?? null },
    });
    return NextResponse.json({
      data: updated,
      pipedrive_activity_id: activity_id,
      pipedrive_warning: pdError ? `Pipedrive log failed: ${pdError}` : null,
      delivery: deliveryAfter?.view ?? null,
    });
  }

  // Send path: shared gates + SES (rate limit already applied above).
  const result = await sendApprovedEmail({
    sb,
    tenantId: auth.user.tenant_id,
    email: email as EmailSendRow,
    actor: userActor(auth.user),
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    appUrl: resolveAppUrl(req),
    skipCancelledPlanCheck: true, // already checked above for both modes
  });
  return sendApprovedResultToResponse(result);
}

export const POST = idempotent("emails.send", postHandler);
