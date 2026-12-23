/**
 * Item 3d: Approve/reject and draft-approve must never overwrite an email that
 * is mid-send ("sending") or already delivered, whether on initial read or across
 * a concurrent claim/send race.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { db } from "./helpers/fake-db";
import {
  commitDraftApprovalUpdate,
  emailApprovalConflict,
  setEmailApprovalStatus,
} from "../lib/emails/status";
import { sendApprovedEmail, type EmailSendRow } from "../lib/mail/send-approved";
import { materializeEmail } from "../lib/email-ab/wave";
import type { Actor } from "../lib/identity/actor";

const T = "00000000-0000-0000-0000-000000000001";
const ACTOR_USER_ID = "00000000-0000-4000-8000-0000000000aa";
const ACTOR_EMAIL = "admin@club.com";
const actor: Actor = {
  kind: "human",
  id: ACTOR_USER_ID,
  label: ACTOR_EMAIL,
  email: ACTOR_EMAIL,
  role: "admin",
  userId: ACTOR_USER_ID,
};

delete process.env.MAIL_PROVIDER;

function emailRow(status: string, extra: Record<string, unknown> = {}) {
  return {
    id: "e1",
    tenant_id: T,
    status,
    status_reason: null as string | null,
    recipient: "success@simulator.amazonses.com",
    subject: "Parceria",
    body_text: "Olá",
    body_html: "<p>Olá</p>",
    company_id: null,
    proposal_id: null,
    sender_member_id: null,
    approved_at: null,
    created_at: "2026-01-01T00:00:00Z",
    metadata: {},
    ...extra,
  };
}

for (const decision of ["approved", "rejected"] as const) {
  test(`setEmailApprovalStatus refuses "${decision}" on a mid-send ("sending") email`, async () => {
    const tables = {
      emails: [
        emailRow("sending", {
          status_reason: "Send unconfirmed — do not retry until reconciled",
        }),
      ],
    };
    const sb = db(tables);
    const res = await setEmailApprovalStatus(sb, {
      tenantId: T,
      emailId: "e1",
      decision,
    });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 409);
      assert.equal(res.code, "email_sending");
    }
    assert.equal(tables.emails[0].status, "sending");
    assert.equal(
      tables.emails[0].status_reason,
      "Send unconfirmed — do not retry until reconciled",
    );
    assert.equal(sb.calls.some((c) => c.op === "update"), false);
  });
}

for (const [lockedStatus, expectedCode] of [
  ["sent", "email_already_sent"],
  ["opened", "email_already_sent"],
  ["replied", "email_already_sent"],
  ["bounced", "email_bounced"],
  ["received", "email_inbound"],
] as const) {
  test(`setEmailApprovalStatus refuses ${lockedStatus} with 409 (${expectedCode})`, async () => {
    for (const decision of ["approved", "rejected"] as const) {
      const tables = { emails: [emailRow(lockedStatus)] };
      const sb = db(tables);
      const res = await setEmailApprovalStatus(sb, {
        tenantId: T,
        emailId: "e1",
        decision,
      });
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.status, 409);
        assert.equal(res.code, expectedCode);
      }
      assert.equal(tables.emails[0].status, lockedStatus);
    }
  });
}

for (const initialStatus of ["draft", "pending_approval", "approved", "failed"] as const) {
  for (const decision of ["approved", "rejected"] as const) {
    test(`setEmailApprovalStatus transitions ${initialStatus} -> ${decision}`, async () => {
      const tables = { emails: [emailRow(initialStatus)] };
      const res = await setEmailApprovalStatus(db(tables), {
        tenantId: T,
        emailId: "e1",
        decision,
      });
      assert.equal(res.ok, true);
      if (res.ok) assert.equal(res.data.status, decision);
      assert.equal(tables.emails[0].status, decision);
    });
  }
}

test("setEmailApprovalStatus blocks approving a reserved-domain recipient, allows rejecting it", async () => {
  const tables = {
    emails: [emailRow("pending_approval", { recipient: "qa@example.com" })],
  };
  const blocked = await setEmailApprovalStatus(db(tables), {
    tenantId: T,
    emailId: "e1",
    decision: "approved",
  });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) {
    assert.equal(blocked.status, 409);
    assert.equal(blocked.code, "reserved_domain");
  }
  assert.equal(tables.emails[0].status, "pending_approval");

  const rejected = await setEmailApprovalStatus(db(tables), {
    tenantId: T,
    emailId: "e1",
    decision: "rejected",
  });
  assert.equal(rejected.ok, true);
  assert.equal(tables.emails[0].status, "rejected");
});

for (const [racedStatus, expectedCode] of [
  ["sending", "email_sending"],
  ["sent", "email_already_sent"],
] as const) {
  test(`setEmailApprovalStatus CAS refuses when row races into "${racedStatus}" before UPDATE`, async () => {
    for (const decision of ["approved", "rejected"] as const) {
      const tables = { emails: [emailRow("pending_approval")] };
      const inner = db(tables);
      const sb = {
        ...inner,
        from(table: string) {
          const q = inner.from(table);
          if (table !== "emails") return q;
          const origUpdate = q.update;
          q.update = (patch: unknown) => {
            tables.emails[0].status = racedStatus;
            return origUpdate(patch);
          };
          return q;
        },
      };

      const res = await setEmailApprovalStatus(sb, {
        tenantId: T,
        emailId: "e1",
        decision,
      });
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.status, 409);
        assert.equal(res.code, expectedCode);
      }
      assert.equal(tables.emails[0].status, racedStatus);
    }
  });
}

test("emailApprovalConflict blocks sending/delivered/bounced/received before Pipedrive draft-approve runs", () => {
  assert.equal(emailApprovalConflict("sending")?.code, "email_sending");
  assert.equal(emailApprovalConflict("sent")?.code, "email_already_sent");
  assert.equal(emailApprovalConflict("opened")?.code, "email_already_sent");
  assert.equal(emailApprovalConflict("replied")?.code, "email_already_sent");
  assert.equal(emailApprovalConflict("bounced")?.code, "email_bounced");
  assert.equal(emailApprovalConflict("received")?.code, "email_inbound");
  assert.equal(emailApprovalConflict("pending_approval"), null);
  assert.equal(emailApprovalConflict("draft"), null);
  assert.equal(emailApprovalConflict("approved"), null);
  assert.equal(emailApprovalConflict("failed"), null);
});

for (const [racedStatus, expectedCode] of [
  ["sending", "email_sending"],
  ["sent", "email_already_sent"],
] as const) {
  test(`commitDraftApprovalUpdate does not clobber "${racedStatus}" or provider_message_id after Pipedrive race`, async () => {
    const tables = {
      emails: [
        emailRow(racedStatus, {
          metadata: { provider_message_id: "ses-msg-123" },
        }),
      ],
    };
    const res = await commitDraftApprovalUpdate(db(tables), {
      tenantId: T,
      emailId: "e1",
      expectedStatus: "approved",
      approvedAt: "2026-01-02T00:00:00Z",
      metadata: { pipedrive_activity_id: 999 },
    });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 409);
      assert.equal(res.code, expectedCode);
    }
    assert.equal(tables.emails[0].status, racedStatus);
    assert.deepEqual(tables.emails[0].metadata, { provider_message_id: "ses-msg-123" });
  });
}

test("commitDraftApprovalUpdate writes approved status and metadata when expectedStatus still matches", async () => {
  const tables = { emails: [emailRow("pending_approval")] };
  const res = await commitDraftApprovalUpdate(db(tables), {
    tenantId: T,
    emailId: "e1",
    expectedStatus: "pending_approval",
    approvedAt: "2026-01-02T00:00:00Z",
    metadata: { pipedrive_activity_id: 42, pipedrive_error: null },
  });
  assert.equal(res.ok, true);
  assert.equal(tables.emails[0].status, "approved");
  assert.equal(tables.emails[0].approved_at, "2026-01-02T00:00:00Z");
  assert.deepEqual(tables.emails[0].metadata, {
    pipedrive_activity_id: 42,
    pipedrive_error: null,
  });
});

test("sendApprovedEmail on a sending row returns email_sending and never tells caller to approve first", async () => {
  const tables = {
    emails: [emailRow("sending")],
    message_events: [],
    agent_actions: [],
  };
  const res = await sendApprovedEmail({
    sb: db(tables) as never,
    tenantId: T,
    email: emailRow("sending") as EmailSendRow,
    actor,
    actorUserId: ACTOR_USER_ID,
    actorEmail: ACTOR_EMAIL,
    appUrl: "https://app.test",
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.status, 409);
    assert.equal(res.code, "email_sending");
    assert.doesNotMatch(res.error, /Approve it first/i);
    assert.match(res.error, /already sending/i);
  }
});

test("materializeEmail promotion CAS does not overwrite a row that raced into sending", async () => {
  const tables = { emails: [emailRow("pending_approval")] };
  const inner = db(tables);
  const sb = {
    ...inner,
    from(table: string) {
      const q = inner.from(table);
      if (table !== "emails") return q;
      const origUpdate = q.update;
      q.update = (patch: unknown) => {
        tables.emails[0].status = "sending";
        return origUpdate(patch);
      };
      return q;
    },
  };

  const result = await materializeEmail(sb, {
    tenantId: T,
    testId: "t1",
    assignment: { id: "asg-1", email: "success@simulator.amazonses.com", email_id: "e1", variant: "A", wave: "test" },
    test: { subject_a: "A", body_a: "a", subject_b: "B", body_b: "b" },
    appUrl: "https://app.test",
    actorUserId: ACTOR_USER_ID,
    actorEmail: ACTOR_EMAIL,
  });
  assert.ok("email" in result);
  assert.equal(result.email.status, "sending");
  assert.equal(tables.emails[0].status, "sending");
});
