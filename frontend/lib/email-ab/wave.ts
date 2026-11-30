/**
 * Claimable, stoppable, re-runnable A/B wave sending.
 * Reclaims assignment status `sending` older than 15 minutes back to `queued`.
 */
import { sendApprovedEmail, type EmailSendRow } from "@/lib/mail/send-approved";
import { injectTrackingPixel, wrapLinksForTracking } from "@/lib/email/template-engine";
import type { Actor } from "@/lib/identity/actor";
import type { AbVariant, AbWave } from "./assign";

type Sb = any;

export const STALE_SENDING_MS = 15 * 60 * 1000;
export const WAVE_BATCH_SIZE = 10;
export const WAVE_CONCURRENCY = 3;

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
    .select("stop_requested_at")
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
  // Prefer RPC-less: select one queued id then conditional update.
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
  test: { subject_a: string; body_a: string; subject_b: string; body_b: string; winner?: string | null },
  variant: AbVariant,
): { subject: string; body: string } {
  if (variant === "A") return { subject: test.subject_a, body: test.body_a };
  return { subject: test.subject_b, body: test.body_b };
}

async function materializeEmail(
  sb: Sb,
  opts: {
    tenantId: string;
    testId: string;
    assignment: Record<string, unknown>;
    test: Record<string, unknown>;
    appUrl: string;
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
      if (existing.status === "sent") return { email: existing as EmailSendRow };
      if (existing.status !== "approved") {
        await sb
          .from("emails")
          .update({
            status: "approved",
            approved_at: existing.approved_at ?? new Date().toISOString(),
          })
          .eq("id", existing.id);
        return { email: { ...(existing as EmailSendRow), status: "approved" } };
      }
      return { email: existing as EmailSendRow };
    }
  }

  const content = variantContent(
    opts.test as { subject_a: string; body_a: string; subject_b: string; body_b: string },
    variant,
  );
  const plain = content.body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const now = new Date().toISOString();
  const { data: row, error } = await sb
    .from("emails")
    .insert({
      tenant_id: opts.tenantId,
      subject: content.subject,
      body_text: plain,
      body_html: content.body,
      recipient: opts.assignment.email,
      status: "approved",
      approved_at: now,
      company_id: opts.assignment.company_id ?? null,
      ab_test_id: opts.testId,
      ab_variant: variant,
      created_by: opts.actorEmail,
      metadata: {
        ab_test_id: opts.testId,
        ab_variant: variant,
        ab_wave: opts.assignment.wave,
        ab_assignment_id: opts.assignment.id,
      },
    })
    .select("*")
    .single();
  if (error || !row) return { error: error?.message ?? "Failed to create email row" };

  let html = String(row.body_html ?? content.body);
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

export type WaveSendSummary = {
  attempted: number;
  sent: number;
  skipped: number;
  failed: number;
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
}): Promise<WaveSendSummary> {
  const { sb, tenantId, testId, wave } = opts;
  const limit = opts.limit ?? WAVE_BATCH_SIZE;

  const reclaimed = await reclaimStaleSending(sb, tenantId, testId, wave);

  const { data: test } = await sb
    .from("email_ab_tests")
    .select("*")
    .eq("id", testId)
    .eq("tenant_id", tenantId)
    .single();
  if (!test) {
    return { attempted: 0, sent: 0, skipped: 0, failed: 0, stopped: false, reclaimed, remaining_queued: 0 };
  }

  const summary: WaveSendSummary = {
    attempted: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    stopped: false,
    reclaimed,
    remaining_queued: 0,
  };

  await sb
    .from("email_ab_tests")
    .update({
      status: "sending",
      started_at: test.started_at ?? new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", testId);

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
        .eq("id", testId);
      break;
    }

    const assignment = await claimNext(sb, tenantId, testId, wave);
    if (!assignment) break;
    summary.attempted += 1;

    // Holdout must have winner variant stamped before send.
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
      await sb
        .from("email_ab_assignments")
        .update({
          status: "failed",
          skip_reason: mat.error,
          updated_at: new Date().toISOString(),
        })
        .eq("id", assignment.id);
      summary.failed += 1;
      continue;
    }

    const result = await sendApprovedEmail({
      sb,
      tenantId,
      email: mat.email,
      actor: opts.actor,
      actorUserId: opts.actorUserId,
      actorEmail: opts.actorEmail,
      appUrl: opts.appUrl,
      skipCancelledPlanCheck: true,
    });

    if (result.ok) {
      await sb
        .from("email_ab_assignments")
        .update({ status: "sent", updated_at: new Date().toISOString() })
        .eq("id", assignment.id);
      summary.sent += 1;
    } else if (result.code === "suppressed_email" || result.code === "suppressed_company" || result.code === "bad_channel" || result.code === "reserved_domain" || result.code === "sender_not_authorized") {
      await sb
        .from("email_ab_assignments")
        .update({
          status: "skipped",
          skip_reason: result.code,
          updated_at: new Date().toISOString(),
        })
        .eq("id", assignment.id);
      summary.skipped += 1;
    } else if (result.code === "send_unconfirmed") {
      // Leave assignment in sending — matches email row; reclaim after 15m
      summary.failed += 1;
    } else {
      await sb
        .from("email_ab_assignments")
        .update({
          status: "failed",
          skip_reason: result.code ?? result.error,
          updated_at: new Date().toISOString(),
        })
        .eq("id", assignment.id);
      summary.failed += 1;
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
    await sb
      .from("email_ab_tests")
      .update({
        status: nextStatus,
        completed_at: nextStatus === "completed" ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", testId)
      .is("stop_requested_at", null);
  }

  return summary;
}
