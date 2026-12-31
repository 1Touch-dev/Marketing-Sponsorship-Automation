/**
 * Shared approve-path gates + SES send for an already-approved emails row.
 * Used by POST /api/emails/[id]/send and Email A/B wave senders — do not
 * re-implement a subset of these gates elsewhere.
 */
import { checkSend } from "@/lib/contacts/store";
import { recordAudit } from "@/lib/audit/log";
import { checkRateLimit } from "@/lib/rate-limit";
import { startWorkflow, completeWorkflow, failWorkflow } from "@/lib/workflow-events";
import { logEmailToPipedrive, existingPipedriveActivity } from "@/lib/pipedrive/email";
import { pushContext, person } from "@/lib/pipedrive/context";
import { loadDelivery, recordMessageEventSafe } from "@/lib/messaging/store";
import type { Actor } from "@/lib/identity/actor";
import { reservedRecipientBlock } from "@/lib/email/reserved-recipient";
import { isDeliveredEmailStatus } from "@/lib/emails/status";
import {
  isUncertainSesFailure,
  OutreachMailNotConfiguredError,
  sendOutreachEmail,
} from "@/lib/mail/outreach";
import { MailError } from "@/lib/mail/ses";
import { logger } from "@/lib/monitoring/logger";
import { resolveClubContext } from "@/lib/tenants/club-context";
import { checkEmailPublicProposalLinks } from "@/lib/proposals/frozen";

type Sb = ReturnType<typeof import("@/lib/supabase/server").supabaseAdmin>;

export type EmailSendRow = {
  id: string;
  tenant_id?: string;
  status: string;
  recipient: string;
  subject?: string | null;
  body_text?: string | null;
  body_html?: string | null;
  proposal_id?: string | null;
  company_id?: string | null;
  sender_member_id?: string | null;
  approved_at?: string | null;
  metadata?: Record<string, unknown> | null;
};

export type SendApprovedOk = {
  ok: true;
  data: Record<string, unknown> | null;
  provider_message_id: string | null;
  provider_message_id_raw: string | null;
  pipedrive_activity_id: number | null;
  pipedrive_warning: string | null;
  delivery: unknown;
};

export type SendApprovedErr = {
  ok: false;
  status: number;
  error: string;
  code?: string;
  hint?: string;
  placeholders?: string[];
  blocks?: unknown;
  delivery?: unknown;
};

export type SendApprovedResult = SendApprovedOk | SendApprovedErr;

export type SendApprovedInput = {
  sb: Sb;
  tenantId: string;
  email: EmailSendRow;
  actor: Actor;
  actorUserId: string;
  actorEmail: string;
  appUrl: string;
  /** When set, applies the same IP/key rate limit as the HTTP send route. */
  rateLimitKey?: string | null;
  /** Skip cancelled agent_actions plan check (A/B materializes fresh rows). Default false. */
  skipCancelledPlanCheck?: boolean;
};

/**
 * Full send gates for mode=send. Caller must already have authz (send_proposal).
 * Does not handle mode=draft approve or Gmail test_only — those stay on the route.
 */
export async function sendApprovedEmail(input: SendApprovedInput): Promise<SendApprovedResult> {
  const { sb, tenantId, actor, actorUserId, actorEmail, appUrl } = input;
  const email = input.email;

  if (input.rateLimitKey) {
    const rl = checkRateLimit(`email-send:${input.rateLimitKey}`, { max: 20, windowMs: 60_000 });
    if (!rl.ok) return { ok: false, status: 429, error: rl.message };
  }

  const reserved = reservedRecipientBlock(String(email.recipient ?? ""));
  if (reserved) {
    return { ok: false, status: 409, error: reserved.message, code: reserved.code };
  }

  if (isDeliveredEmailStatus(email.status)) {
    return { ok: false, status: 409, error: "Email already sent" };
  }

  if (!input.skipCancelledPlanCheck) {
    const { data: lastPlan } = await sb
      .from("agent_actions")
      .select("id, state")
      .eq("tenant_id", tenantId)
      .eq("effect", "send_email")
      .eq("target_id", email.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if ((lastPlan as { state?: string } | null)?.state === "cancelled") {
      return {
        ok: false,
        status: 409,
        error:
          "The plan to send this email was cancelled, so it cannot be approved or sent from here. Make a new send plan for it if it should still go out.",
        code: "plan_cancelled",
      };
    }
  }

  const current = await loadDelivery(sb, tenantId, email.id);
  if (current && !current.view.canSend) {
    return {
      ok: false,
      status: 409,
      error: current.view.blockedReason ?? "Cannot send",
      code: current.view.state,
      delivery: current.view,
    };
  }

  if (email.status === "sending") {
    return {
      ok: false,
      status: 409,
      error: "Email is already sending — wait for delivery or reconcile before retrying.",
      code: "email_sending",
    };
  }

  if (email.status !== "approved") {
    return {
      ok: false,
      status: 409,
      error: `Email must be approved before sending (current status: "${email.status}"). Approve it first.`,
    };
  }

  const standing = await checkSend(sb, tenantId, email);
  if (!standing.allowed) {
    return {
      ok: false,
      status: 409,
      error: standing.blocks[0].message,
      code: standing.blocks[0].code,
      blocks: standing.blocks,
    };
  }

  const { hasUnresolvedVariables } = await import("@/lib/email/template-engine");
  const bodyToCheck = (email.body_html ?? "") + (email.body_text ?? "") + (email.subject ?? "");
  const unresolvedPlaceholders = hasUnresolvedVariables(bodyToCheck);
  if (unresolvedPlaceholders.length > 0) {
    return {
      ok: false,
      status: 400,
      error: "Email contains unresolved placeholders. Please fix before sending.",
      placeholders: unresolvedPlaceholders,
      hint: "Common fixes: select a sender profile, or ensure the proposal has a linked company with a contact name.",
    };
  }

  const linkGate = await checkEmailPublicProposalLinks(sb, tenantId, email);
  if (!linkGate.ok) {
    return {
      ok: false,
      status: linkGate.status,
      error: linkGate.error,
      code: linkGate.code,
    };
  }

  const { data: claimed } = await sb
    .from("emails")
    .update({ status: "sending" })
    .eq("id", email.id)
    .eq("tenant_id", tenantId)
    .eq("status", "approved")
    .select("id")
    .maybeSingle();
  if (!claimed) {
    return { ok: false, status: 409, error: "Email is already sending or was just sent" };
  }

  const eventId = await startWorkflow({
    workflow_name: "email.send",
    entity_type: "email",
    entity_id: email.id,
    metadata: { mode: "send" },
  });

  let activity_id: number | null = null;
  let pdError: string | null = null;
  let updated: Record<string, unknown> | null = null;
  let bareMessageId: string | null = null;
  let rawMessageId: string | null = null;

  await recordMessageEventSafe(sb, tenantId, email.id, {
    event_type: "send_attempted",
    source: "platform",
    actor_user_id: actorUserId,
    actor_email: actorEmail,
  });

  try {
    const club = await resolveClubContext(tenantId);
    const clubName = club.club_facts.short_name ?? club.club_facts.club_name;
    const sesResult = await sendOutreachEmail({
      to: String(email.recipient ?? ""),
      subject: String(email.subject ?? ""),
      bodyText: String(email.body_text ?? ""),
      bodyHtml: email.body_html ? String(email.body_html) : null,
      replyTo: null,
      tenantId,
      appUrl,
      clubName,
    });
    bareMessageId = sesResult.bareMessageId;
    rawMessageId = sesResult.rawMessageId;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const uncertain = isUncertainSesFailure(err);

    if (uncertain) {
      await recordMessageEventSafe(sb, tenantId, email.id, {
        event_type: "outcome_unknown",
        source: "provider",
        provider: "ses",
        detail: { error: message },
      });
      await sb
        .from("emails")
        .update({
          status: "sending",
          status_reason: "Send unconfirmed — do not retry until reconciled",
        })
        .eq("id", email.id)
        .eq("tenant_id", tenantId)
        .eq("status", "sending");
      if (eventId) await failWorkflow(eventId, message);
      return {
        ok: false,
        status: 504,
        error: message,
        code: "send_unconfirmed",
        hint: "The provider may already have the message. Do not click Send again until this is reconciled.",
      };
    }

    await recordMessageEventSafe(sb, tenantId, email.id, {
      event_type: "failed",
      source: "provider",
      provider: "ses",
      detail: { error: message },
    });
    await sb
      .from("emails")
      .update({ status: "approved", status_reason: null })
      .eq("id", email.id)
      .eq("tenant_id", tenantId)
      .eq("status", "sending");
    if (eventId) await failWorkflow(eventId, message);
    const status = err instanceof OutreachMailNotConfiguredError ? 503 : err instanceof MailError ? 502 : 500;
    return { ok: false, status, error: message };
  }

  await recordMessageEventSafe(sb, tenantId, email.id, {
    event_type: "provider_accepted",
    source: "provider",
    provider: "ses",
    provider_receipt_id: bareMessageId,
    detail: { provider_message_id_raw: rawMessageId },
  });

  const sentMetadata = {
    ...(email.metadata as Record<string, unknown> ?? {}),
    provider_message_id: bareMessageId,
    provider_message_id_raw: rawMessageId,
  };

  try {
    // Approving the draft already put it in Pipedrive; sending must not add the same email a second time.
    const earlier = existingPipedriveActivity(email.metadata);
    const pdResult = earlier !== null
      ? { activity_id: earlier, error: undefined }
      : await logEmailToPipedrive(
          pushContext(sb, tenantId, person(actorEmail), "email_logged", email.id),
          email.proposal_id ?? null,
          { subject: email.subject ?? "", bodyHtml: email.body_html ?? email.body_text ?? "" },
        );
    activity_id = pdResult.activity_id;
    pdError = pdResult.error ?? null;

    const { data: updatedRow, error: updErr } = await sb
      .from("emails")
      .update({
        status: "sent",
        approved_at: email.approved_at ?? new Date().toISOString(),
        sent_at: new Date().toISOString(),
        status_reason: null,
        metadata: {
          ...sentMetadata,
          pipedrive_activity_id: activity_id,
          pipedrive_error: pdError ?? null,
        },
      })
      .eq("id", email.id)
      .eq("tenant_id", tenantId)
      .select("*")
      .single();
    if (updErr) throw new Error(updErr.message);
    updated = updatedRow;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    pdError = pdError ?? message;
    logger.error("Outreach SES accepted but DB/CRM persistence failed — do not retry send", {
      route: "sendApprovedEmail",
      email_id: email.id,
      provider_message_id: bareMessageId,
      provider_message_id_raw: rawMessageId,
      error: message,
    });

    const { data: fallback } = await sb
      .from("emails")
      .update({
        status: "sent",
        sent_at: new Date().toISOString(),
        status_reason: null,
        metadata: {
          ...sentMetadata,
          pipedrive_error: pdError,
        },
      })
      .eq("id", email.id)
      .eq("tenant_id", tenantId)
      .select("*")
      .maybeSingle();

    if (fallback) {
      updated = fallback;
    } else {
      await recordMessageEventSafe(sb, tenantId, email.id, {
        event_type: "outcome_unknown",
        source: "platform",
        provider: "ses",
        provider_receipt_id: bareMessageId,
        detail: { error: message, note: "SES accepted; row update failed" },
      });
      const { data: stuck } = await sb
        .from("emails")
        .update({
          status: "sending",
          status_reason: `Send unconfirmed after SES accept (message ${bareMessageId}) — do not retry`,
          metadata: sentMetadata,
        })
        .eq("id", email.id)
        .eq("tenant_id", tenantId)
        .select("*")
        .maybeSingle();
      updated = stuck;
    }
  }

  await recordMessageEventSafe(sb, tenantId, email.id, {
    event_type: pdError ? "crm_activity_failed" : "crm_activity_recorded",
    source: "crm",
    actor_user_id: actorUserId,
    actor_email: actorEmail,
    detail: { pipedrive_activity_id: activity_id, error: pdError ?? null },
  });

  if (eventId) {
    await completeWorkflow(eventId, {
      pipedrive_activity_id: activity_id,
      mode: "send",
      provider_message_id: bareMessageId,
    });
  }

  const deliveryAfter = await loadDelivery(sb, tenantId, email.id);

  await recordAudit({
    actor,
    entity_type: "email",
    entity_id: email.id,
    action: "email.sent",
    metadata: {
      recipient: email.recipient,
      provider_message_id: bareMessageId,
      provider_message_id_raw: rawMessageId,
      pipedrive_activity_id: activity_id,
      pipedrive_error: pdError ?? null,
      ab_test_id: (email.metadata as Record<string, unknown> | null)?.ab_test_id ?? null,
      ab_variant: (email.metadata as Record<string, unknown> | null)?.ab_variant ?? null,
    },
  });

  return {
    ok: true,
    data: updated,
    provider_message_id: bareMessageId,
    provider_message_id_raw: rawMessageId,
    pipedrive_activity_id: activity_id,
    pipedrive_warning: pdError ? `Pipedrive log failed: ${pdError}` : null,
    delivery: deliveryAfter?.view ?? null,
  };
}

export function sendApprovedResultToResponse(result: SendApprovedResult): Response {
  if (result.ok) {
    return Response.json({
      data: result.data,
      provider_message_id: result.provider_message_id,
      pipedrive_activity_id: result.pipedrive_activity_id,
      pipedrive_warning: result.pipedrive_warning,
      delivery: result.delivery,
    });
  }
  const body: Record<string, unknown> = { error: result.error };
  if (result.code) body.code = result.code;
  if (result.hint) body.hint = result.hint;
  if (result.placeholders) {
    body.placeholders = result.placeholders;
    body.hint = result.hint;
  }
  if (result.blocks) body.blocks = result.blocks;
  if (result.delivery) body.delivery = result.delivery;
  return Response.json(body, { status: result.status });
}
