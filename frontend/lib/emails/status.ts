import { reservedRecipientBlock } from "../email/reserved-recipient";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = any;

/** Outbound statuses that mean the message already left via SES (or was replied to). */
export const DELIVERED_EMAIL_STATUSES = ["sent", "opened", "replied"] as const;

export type DeliveredEmailStatus = (typeof DELIVERED_EMAIL_STATUSES)[number];

export function isDeliveredEmailStatus(status: string | null | undefined): boolean {
  return !!status && (DELIVERED_EMAIL_STATUSES as readonly string[]).includes(status);
}

export type EmailApprovalConflictCode =
  | "email_already_sent"
  | "email_sending"
  | "email_bounced"
  | "email_inbound";

export type EmailApprovalConflict = {
  status: 409;
  error: string;
  code: EmailApprovalConflictCode;
};

/**
 * Returns a 409 conflict when an email is in a state that approve/reject must
 * never overwrite (mid-send, already delivered, bounced, or inbound).
 */
export function emailApprovalConflict(status: string | null | undefined): EmailApprovalConflict | null {
  if (isDeliveredEmailStatus(status)) {
    return { status: 409, error: "Email already sent", code: "email_already_sent" };
  }
  if (status === "sending") {
    return {
      status: 409,
      error: "Email is currently being sent and cannot be approved or rejected until delivery settles.",
      code: "email_sending",
    };
  }
  if (status === "bounced") {
    return {
      status: 409,
      error: "Email already bounced and cannot be approved or rejected.",
      code: "email_bounced",
    };
  }
  if (status === "received") {
    return {
      status: 409,
      error: "Inbound email cannot be approved or rejected.",
      code: "email_inbound",
    };
  }
  return null;
}

export type EmailApprovalMutationError = {
  ok: false;
  status: 404 | 409 | 500;
  error: string;
  code?: EmailApprovalConflictCode | "reserved_domain" | "status_conflict";
};

async function resolveLostApprovalCas(
  sb: Sb,
  tenantId: string,
  emailId: string,
): Promise<EmailApprovalMutationError> {
  const { data: latest, error } = await sb
    .from("emails")
    .select("status")
    .eq("id", emailId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) return { ok: false, status: 500, error: error.message };
  if (!latest) return { ok: false, status: 404, error: "Email not found" };
  const currentStatus = (latest as { status?: string }).status;
  const conflict = emailApprovalConflict(currentStatus);
  if (conflict) return { ok: false, ...conflict };
  return {
    ok: false,
    status: 409,
    error: `Email status changed to "${String(currentStatus ?? "unknown")}" while saving — refresh and try again.`,
    code: "status_conflict",
  };
}

export type SetEmailApprovalStatusResult =
  | { ok: true; data: { id: string; status: string } }
  | EmailApprovalMutationError;

/**
 * Atomically applies an approve/reject decision (`PATCH /api/emails/[id]/status`)
 * only when the email is still in the non-sending, non-delivered state observed
 * on load.
 */
export async function setEmailApprovalStatus(
  sb: Sb,
  input: {
    tenantId: string;
    emailId: string;
    decision: "approved" | "rejected";
  },
): Promise<SetEmailApprovalStatusResult> {
  const { tenantId, emailId, decision } = input;
  const { data: existing, error: loadErr } = await sb
    .from("emails")
    .select("id, recipient, status")
    .eq("id", emailId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (loadErr) return { ok: false, status: 500, error: loadErr.message };
  if (!existing) return { ok: false, status: 404, error: "Email not found" };

  const currentStatus = String((existing as { status?: string }).status ?? "");
  const conflict = emailApprovalConflict(currentStatus);
  if (conflict) return { ok: false, ...conflict };

  if (decision === "approved") {
    const reserved = reservedRecipientBlock(String((existing as { recipient?: string }).recipient ?? ""));
    if (reserved) {
      return { ok: false, status: 409, error: reserved.message, code: reserved.code };
    }
  }

  const { data, error } = await sb
    .from("emails")
    .update({ status: decision })
    .eq("id", emailId)
    .eq("tenant_id", tenantId)
    .eq("status", currentStatus)
    .select("id, status")
    .maybeSingle();
  if (error) return { ok: false, status: 500, error: error.message };
  if (!data) return resolveLostApprovalCas(sb, tenantId, emailId);

  return { ok: true, data: data as { id: string; status: string } };
}

export type CommitDraftApprovalResult =
  | { ok: true; data: Record<string, unknown> }
  | EmailApprovalMutationError;

/**
 * Commits `mode === "draft"` ("Approve & log to Pipedrive") only if no
 * concurrent caller claimed the email for sending (or delivered it) while the
 * CRM call was in flight.
 */
export async function commitDraftApprovalUpdate(
  sb: Sb,
  input: {
    tenantId: string;
    emailId: string;
    expectedStatus: string;
    approvedAt?: string;
    metadata: Record<string, unknown>;
  },
): Promise<CommitDraftApprovalResult> {
  const { tenantId, emailId, expectedStatus, metadata } = input;
  const approvedAt = input.approvedAt ?? new Date().toISOString();

  const { data, error } = await sb
    .from("emails")
    .update({
      status: "approved",
      approved_at: approvedAt,
      metadata,
    })
    .eq("id", emailId)
    .eq("tenant_id", tenantId)
    .eq("status", expectedStatus)
    .select("*")
    .maybeSingle();
  if (error) return { ok: false, status: 500, error: error.message };
  if (!data) return resolveLostApprovalCas(sb, tenantId, emailId);

  return { ok: true, data: data as Record<string, unknown> };
}
