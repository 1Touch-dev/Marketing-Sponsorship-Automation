/**
 * Claimable, stoppable, re-runnable A/B wave sending.
 * Reclaims assignment status `sending` older than 15 minutes back to `queued`.
 * Never resets an emails row from `sending` → `approved`.
 */
import {
  sendApprovedEmail,
  type EmailSendRow,
  type SendApprovedResult,
} from "@/lib/mail/send-approved";
import { injectTrackingPixel, wrapLinksForTracking } from "@/lib/email/template-engine";
import { isDeliveredEmailStatus } from "@/lib/emails/status";
import type { Actor } from "@/lib/identity/actor";
import type { AbVariant, AbWave } from "./assign";
import {
  applyFirstNameMerge,
  FALLBACK_FIRST_NAME,
  firstNameFromFullName,
  stillHasUnresolvedAfterMerge,
  textNeedsFirstNameMerge,
} from "./merge";

type Sb = any;

export const STALE_SENDING_MS = 15 * 60 * 1000;
export const WAVE_BATCH_SIZE = 10;
export const WAVE_CONCURRENCY = 3;
export const MAX_SEND_ATTEMPTS = 3;

export type WaveSendFn = (input: {
  sb: Sb;
  tenantId: string;
  email: EmailSendRow;
  actor: Actor;
  actorUserId: string;
  actorEmail: string;
  appUrl: string;
}) => Promise<SendApprovedResult>;

const defaultSendFn: WaveSendFn = (input) =>
  sendApprovedEmail({ ...input, skipCancelledPlanCheck: true });

export async function reclaimStaleSending(
  sb: Sb,
  tenantId: string,
  testId: string,
  wave: AbWave,
): Promise<number> {
  const cutoff = new Date(Date.now() - STALE_SENDING_MS).toISOString();
  const { data } = await sb
    .from("email_ab_assignments")
    .update({ status: "queued", claimed_at: null, updated_at: new Date().toISOString() })
    .eq("tenant_id", tenantId)
    .eq("ab_test_id", testId)
    .eq("wave", wave)
    .eq("status", "sending")
    .lt("claimed_at", cutoff)
    .select("id");
  return (data ?? []).length;
}

async function isStopRequested(sb: Sb, tenantId: string, testId: string): Promise<boolean> {
  const { data } = await sb
    .from("email_ab_tests")
    .select("stop_requested_at, status")
    .eq("id", testId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  return Boolean(data?.stop_requested_at);
}

async function claimNext(
  sb: Sb,
  tenantId: string,
  testId: string,
  wave: AbWave,
): Promise<Record<string, unknown> | null> {
  const { data: next } = await sb
    .from("email_ab_assignments")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("ab_test_id", testId)
    .eq("wave", wave)
    .eq("status", "queued")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!next) return null;

  const now = new Date().toISOString();
  const { data: claimed } = await sb
    .from("email_ab_assignments")
    .update({ status: "sending", claimed_at: now, updated_at: now })
    .eq("id", next.id)
    .eq("status", "queued")
    .select("*")
    .maybeSingle();
  return claimed;
}

function variantContent(
  test: { subject_a: string; body_a: string; subject_b: string; body_b: string },
  variant: AbVariant,
): { subject: string; body: string } {
  if (variant === "A") return { subject: test.subject_a, body: test.body_a };
  return { subject: test.subject_b, body: test.body_b };
}

async function resolveFirstName(
  sb: Sb,
  tenantId: string,
  assignment: Record<string, unknown>,
): Promise<string | null> {
  if (typeof assignment.first_name === "string" && assignment.first_name.trim()) {
    return assignment.first_name.trim();
  }
  if (assignment.contact_id) {
    const { data: contact } = await sb
      .from("contacts")
      .select("full_name")
      .eq("id", assignment.contact_id)
      .eq("tenant_id", tenantId)
      .maybeSingle();
    return firstNameFromFullName(contact?.full_name);
  }
  return null;
}

/** Exported for unit tests of the status guard. */
export async function materializeEmail(
  sb: Sb,
  opts: {
    tenantId: string;
    testId: string;
    assignment: Record<string, unknown>;
    test: Record<string, unknown>;
    appUrl: string;
    actorUserId: string;
    actorEmail: string;
  },
): Promise<{ email: EmailSendRow } | { skip: string } | { error: string }> {
  const variant = (opts.assignment.variant as AbVariant | null)
    ?? (opts.test.winner as AbVariant | null);
  if (!variant) return { skip: "no_variant" };

  if (opts.assignment.email_id) {
    const { data: existing } = await sb
      .from("emails")
      .select("*")
      .eq("id", opts.assignment.email_id)
      .eq("tenant_id", opts.tenantId)
      .maybeSingle();
    if (existing) {
      if (isDeliveredEmailStatus(existing.status)) return { email: existing as EmailSendRow };
      if (existing.status === "approved") return { email: existing as EmailSendRow };
      if (existing.status === "draft" || existing.status === "pending_approval") {
        const priorStatus = String(existing.status);
        const approvedAt = existing.approved_at ?? new Date().toISOString();
        const { data: promoted } = await sb
          .from("emails")
          .update({ status: "approved", approved_at: approvedAt })
          .eq("id", existing.id)
          .eq("tenant_id", opts.tenantId)
          .eq("status", priorStatus)
          .select("*")
          .maybeSingle();
        if (promoted) return { email: promoted as EmailSendRow };
        const { data: refreshed } = await sb
          .from("emails")
          .select("*")
          .eq("id", existing.id)
          .eq("tenant_id", opts.tenantId)
          .maybeSingle();
        if (refreshed) {
          if (
            isDeliveredEmailStatus(refreshed.status) ||
            refreshed.status === "approved" ||
            refreshed.status === "sending"
          ) {
            return { email: refreshed as EmailSendRow };
          }
          return { skip: `email_status_${refreshed.status}` };
        }
      }
      if (existing.status === "sending") {
        // Never reset sending → approved (blocks double-send after unconfirmed SES).
        return { email: existing as EmailSendRow };
      }
      return { skip: `email_status_${existing.status}` };
    }
  }

  const raw = variantContent(
    opts.test as { subject_a: string; body_a: string; subject_b: string; body_b: string },
    variant,
  );
  let firstName = await resolveFirstName(sb, opts.tenantId, opts.assignment);
  if (!firstName && (textNeedsFirstNameMerge(raw.subject) || textNeedsFirstNameMerge(raw.body))) {
    firstName = FALLBACK_FIRST_NAME;
  }
  let subject = applyFirstNameMerge(raw.subject, firstName);
  let body = applyFirstNameMerge(raw.body, firstName);
  const unresolved = [
    ...stillHasUnresolvedAfterMerge(subject),
    ...stillHasUnresolvedAfterMerge(body),
  ];
  if (unresolved.length > 0) {
    return { skip: "unresolved_placeholders" };
  }

  const plain = body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const now = new Date().toISOString();
  const campaignId =
    variant === "A"
      ? (opts.test.campaign_a_id as string | null | undefined) ?? null
      : (opts.test.campaign_b_id as string | null | undefined) ?? null;
  const { data: row, error } = await sb
    .from("emails")
    .insert({
      tenant_id: opts.tenantId,
      subject,
      body_text: plain,
      body_html: body,
      recipient: opts.assignment.email,
      status: "approved",
      approved_at: now,
      company_id: opts.assignment.company_id ?? null,
      ab_test_id: opts.testId,
      ab_variant: variant,
      // Leave emails.created_by null — FK targets legacy public.users; actor is platform_users.
      metadata: {
        ab_test_id: opts.testId,
        ab_variant: variant,
        ab_wave: opts.assignment.wave,
        ab_assignment_id: opts.assignment.id,
        created_by_user_id: opts.actorUserId,
        created_by_email: opts.actorEmail,
        ...(campaignId ? { campaign_id: campaignId } : {}),
      },
    })
    .select("*")
    .single();
  if (error || !row) return { error: error?.message ?? "Failed to create email row" };

  let html = String(row.body_html ?? body);
  html = wrapLinksForTracking(html, row.id, opts.appUrl);
  html = injectTrackingPixel(html, row.id, opts.appUrl);
  await sb
    .from("emails")
    .update({ body_html: html })
    .eq("id", row.id)
    .eq("tenant_id", opts.tenantId);

  await sb
    .from("email_ab_assignments")
    .update({ email_id: row.id, updated_at: now })
    .eq("id", opts.assignment.id);

  return {
    email: {
      ...(row as EmailSendRow),
      body_html: html,
      status: "approved",
      approved_at: now,
      metadata: {
        ...(row.metadata as Record<string, unknown> ?? {}),
        ab_test_id: opts.testId,
        ab_variant: variant,
      },
    },
  };
}

function isTransientSendFailure(result: SendApprovedResult): boolean {
  if (result.ok) return false;
  if (result.code === "send_unconfirmed") return true;
  if (result.status >= 500) return true;
  return false;
}

function isSkipSendFailure(result: SendApprovedResult): boolean {
  if (result.ok) return false;
  return (
    result.code === "suppressed_email"
    || result.code === "suppressed_company"
    || result.code === "bad_channel"
    || result.code === "reserved_domain"
    || result.code === "sender_not_authorized"
  );
}

async function requeueOrFail(
  sb: Sb,
  assignment: Record<string, unknown>,
  reason: string,
): Promise<"requeued" | "failed"> {
  const attempts = Number(assignment.attempt_count ?? 0) + 1;
  const now = new Date().toISOString();
  if (attempts < MAX_SEND_ATTEMPTS) {
    await sb
      .from("email_ab_assignments")
      .update({
        status: "queued",
        attempt_count: attempts,
        claimed_at: null,
        skip_reason: reason,
        updated_at: now,
      })
      .eq("id", assignment.id);
    return "requeued";
  }
  await sb
    .from("email_ab_assignments")
    .update({
      status: "failed",
      attempt_count: attempts,
      skip_reason: reason,
      updated_at: now,
    })
    .eq("id", assignment.id);
  return "failed";
}

export type WaveSendSummary = {
  attempted: number;
  sent: number;
  skipped: number;
  failed: number;
  requeued: number;
  stopped: boolean;
  reclaimed: number;
  remaining_queued: number;
};

export async function runWaveBatch(opts: {
  sb: Sb;
  tenantId: string;
  testId: string;
  wave: AbWave;
  actor: Actor;
  actorUserId: string;
  actorEmail: string;
  appUrl: string;
  limit?: number;
  /** Injected for tests; defaults to sendApprovedEmail. */
  sendFn?: WaveSendFn;
}): Promise<WaveSendSummary> {
  const { sb, tenantId, testId, wave } = opts;
  const limit = opts.limit ?? WAVE_BATCH_SIZE;
  const sendFn = opts.sendFn ?? defaultSendFn;

  const reclaimed = await reclaimStaleSending(sb, tenantId, testId, wave);

  const { data: test } = await sb
    .from("email_ab_tests")
    .select("*")
    .eq("id", testId)
    .eq("tenant_id", tenantId)
    .single();
  if (!test) {
    return {
      attempted: 0, sent: 0, skipped: 0, failed: 0, requeued: 0,
      stopped: false, reclaimed, remaining_queued: 0,
    };
  }

  const summary: WaveSendSummary = {
    attempted: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    requeued: 0,
    stopped: false,
    reclaimed,
    remaining_queued: 0,
  };

  // Do not overwrite completed; respect an already-set stop flag.
  if (test.status === "completed") {
    return summary;
  }
  if (test.stop_requested_at) {
    summary.stopped = true;
    return summary;
  }

  await sb
    .from("email_ab_tests")
    .update({
      status: "sending",
      started_at: test.started_at ?? new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", testId)
    .neq("status", "completed")
    .is("stop_requested_at", null);

  for (let i = 0; i < limit; i++) {
    if (await isStopRequested(sb, tenantId, testId)) {
      summary.stopped = true;
      await sb
        .from("email_ab_assignments")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("ab_test_id", testId)
        .eq("wave", wave)
        .eq("status", "queued");
      await sb
        .from("email_ab_tests")
        .update({
          status: "stopped",
          stopped_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", testId)
        .neq("status", "completed");
      break;
    }

    const assignment = await claimNext(sb, tenantId, testId, wave);
    if (!assignment) break;
    summary.attempted += 1;

    if (wave === "holdout" && !assignment.variant) {
      if (!test.winner) {
        await sb
          .from("email_ab_assignments")
          .update({
            status: "failed",
            skip_reason: "winner_not_set",
            updated_at: new Date().toISOString(),
          })
          .eq("id", assignment.id);
        summary.failed += 1;
        continue;
      }
      await sb
        .from("email_ab_assignments")
        .update({ variant: test.winner, updated_at: new Date().toISOString() })
        .eq("id", assignment.id);
      assignment.variant = test.winner;
    }

    const mat = await materializeEmail(sb, {
      tenantId,
      testId,
      assignment,
      test,
      appUrl: opts.appUrl,
      actorUserId: opts.actorUserId,
      actorEmail: opts.actorEmail,
    });

    if ("skip" in mat) {
      await sb
        .from("email_ab_assignments")
        .update({
          status: "skipped",
          skip_reason: mat.skip,
          updated_at: new Date().toISOString(),
        })
        .eq("id", assignment.id);
      summary.skipped += 1;
      continue;
    }
    if ("error" in mat) {
      const outcome = await requeueOrFail(sb, assignment, mat.error);
      if (outcome === "requeued") summary.requeued += 1;
      else summary.failed += 1;
      continue;
    }

    // Already-sent email from a prior crash: mark assignment sent, do not SES again.
    if (isDeliveredEmailStatus(mat.email.status)) {
      await sb
        .from("email_ab_assignments")
        .update({ status: "sent", skip_reason: null, updated_at: new Date().toISOString() })
        .eq("id", assignment.id);
      summary.sent += 1;
      continue;
    }

    const result = await sendFn({
      sb,
      tenantId,
      email: mat.email,
      actor: opts.actor,
      actorUserId: opts.actorUserId,
      actorEmail: opts.actorEmail,
      appUrl: opts.appUrl,
    });

    if (result.ok) {
      await sb
        .from("email_ab_assignments")
        .update({ status: "sent", skip_reason: null, updated_at: new Date().toISOString() })
        .eq("id", assignment.id);
      summary.sent += 1;
    } else if (isSkipSendFailure(result)) {
      await sb
        .from("email_ab_assignments")
        .update({
          status: "skipped",
          skip_reason: result.code ?? result.error,
          updated_at: new Date().toISOString(),
        })
        .eq("id", assignment.id);
      summary.skipped += 1;
    } else if (isTransientSendFailure(result) || result.code === "send_unconfirmed") {
      // Leave email row as shared send left it; requeue assignment if under attempt limit.
      // send_unconfirmed: email stays `sending` — do not flip to approved.
      if (result.code === "send_unconfirmed") {
        // Keep assignment in sending until stale reclaim; count as failed attempt toward limit via attempt_count bump without clearing email.
        const attempts = Number(assignment.attempt_count ?? 0) + 1;
        const now = new Date().toISOString();
        if (attempts < MAX_SEND_ATTEMPTS) {
          // Stay `sending` on assignment to match email; reclaim will requeue after 15m
          await sb
            .from("email_ab_assignments")
            .update({ attempt_count: attempts, skip_reason: "send_unconfirmed", updated_at: now })
            .eq("id", assignment.id);
          summary.failed += 1;
        } else {
          await sb
            .from("email_ab_assignments")
            .update({
              status: "failed",
              attempt_count: attempts,
              skip_reason: "send_unconfirmed",
              updated_at: now,
            })
            .eq("id", assignment.id);
          summary.failed += 1;
        }
      } else {
        const outcome = await requeueOrFail(sb, assignment, result.code ?? result.error);
        if (outcome === "requeued") summary.requeued += 1;
        else summary.failed += 1;
      }
    } else {
      const outcome = await requeueOrFail(sb, assignment, result.code ?? result.error);
      if (outcome === "requeued") summary.requeued += 1;
      else summary.failed += 1;
    }
  }

  const { count } = await sb
    .from("email_ab_assignments")
    .select("id", { count: "exact", head: true })
    .eq("ab_test_id", testId)
    .eq("wave", wave)
    .eq("status", "queued");
  summary.remaining_queued = count ?? 0;

  if (!summary.stopped) {
    const nextStatus =
      summary.remaining_queued > 0
        ? "running"
        : wave === "holdout"
          ? "completed"
          : "running";
    const patch: Record<string, unknown> = {
      status: nextStatus,
      updated_at: new Date().toISOString(),
    };
    if (nextStatus === "completed") patch.completed_at = new Date().toISOString();
    await sb
      .from("email_ab_tests")
      .update(patch)
      .eq("id", testId)
      .is("stop_requested_at", null)
      .neq("status", "completed");
  }

  return summary;
}

export async function runWaveAll(
  opts: Parameters<typeof runWaveBatch>[0] & {
    maxBatches?: number;
    /** Hard cap on total attempts for this click (e.g. max_review_batch). */
    maxSend?: number;
  },
) {
  const maxBatches = opts.maxBatches ?? 50;
  const maxSend = opts.maxSend ?? Infinity;
  const totals: WaveSendSummary & { batches: number; capped: boolean } = {
    attempted: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    requeued: 0,
    stopped: false,
    reclaimed: 0,
    remaining_queued: 0,
    batches: 0,
    capped: false,
  };
  for (let b = 0; b < maxBatches; b++) {
    const remainingBudget = maxSend - totals.attempted;
    if (remainingBudget <= 0) {
      totals.capped = true;
      break;
    }
    const limit = Math.min(opts.limit ?? WAVE_BATCH_SIZE, remainingBudget);
    const s = await runWaveBatch({ ...opts, limit });
    totals.batches += 1;
    totals.attempted += s.attempted;
    totals.sent += s.sent;
    totals.skipped += s.skipped;
    totals.failed += s.failed;
    totals.requeued += s.requeued;
    totals.reclaimed += s.reclaimed;
    totals.remaining_queued = s.remaining_queued;
    if (s.stopped) {
      totals.stopped = true;
      break;
    }
    if (s.remaining_queued === 0 || s.attempted === 0) break;
    if (totals.attempted >= maxSend) {
      totals.capped = true;
      break;
    }
  }
  return totals;
}
