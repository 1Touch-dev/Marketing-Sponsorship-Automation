/**
 * Emails that already left (sent, opened, replied) are treated the same on
 * every send path: broker gates, the agent send tool and sendApprovedEmail.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { db } from "./helpers/fake-db";
import { emailSendGates } from "../lib/actions/broker";
import { toolSendEmail } from "../lib/agents/tools";
import { sendApprovedEmail, type EmailSendRow } from "../lib/mail/send-approved";
import type { Actor } from "../lib/identity/actor";

const T = "00000000-0000-0000-0000-000000000001";
const ACTOR_USER_ID = "00000000-0000-4000-8000-0000000000aa";
const ACTOR_EMAIL = "admin@club.com";
const actor: Actor = { kind: "human", id: ACTOR_USER_ID, label: ACTOR_EMAIL, email: ACTOR_EMAIL, role: "admin", userId: ACTOR_USER_ID };
const DELIVERED = ["sent", "opened", "replied"] as const;

delete process.env.MAIL_PROVIDER;

function emailRow(status: string, extra: Record<string, unknown> = {}) {
  return {
    id: "e1",
    tenant_id: T,
    status,
    recipient: "success@simulator.amazonses.com",
    subject: "Hi",
    body_text: "x",
    body_html: null,
    company_id: null,
    proposal_id: null,
    sender_member_id: null,
    approved_at: "2026-01-01T00:00:00Z",
    created_at: "2026-01-01T00:00:00Z",
    metadata: {},
    ...extra,
  };
}

const noDb = {
  from() {
    throw new Error("should not touch the database");
  },
};

for (const status of DELIVERED) {
  test(`emailSendGates refuses a ${status} email as already sent`, async () => {
    const sb = db({ emails: [emailRow(status, { sent_at: "2026-01-01T00:01:00Z" })] });
    const g = await emailSendGates(sb, "e1");
    assert.equal(g.ok, false);
    assert.deepEqual(g.gates, { email: "already sent" });
  });

  test(`toolSendEmail treats a ${status} email as already sent without claiming or calling SES`, async () => {
    const tables = { emails: [emailRow(status, { sent_at: "2026-01-01T00:01:00Z" })] };
    const sb = db(tables);
    let sesCalled = false;
    const r = await toolSendEmail(
      { email_id: "e1" },
      { sb: sb as never, appUrl: "https://app.test", send: async () => { sesCalled = true; return { messageId: "nope" }; } },
    );
    assert.equal(r.success, true);
    assert.deepEqual(r.data, { sent: true, already_sent: true });
    assert.equal(sesCalled, false);
    assert.equal(sb.calls.some((c) => c.op === "update"), false);
    assert.equal(tables.emails[0].status, status);
  });

  test(`sendApprovedEmail returns 409 for a ${status} email without touching the database`, async () => {
    const r = await sendApprovedEmail({
      sb: noDb as never,
      tenantId: T,
      email: emailRow(status) as EmailSendRow,
      actor,
      actorUserId: ACTOR_USER_ID,
      actorEmail: ACTOR_EMAIL,
      appUrl: "https://app.test",
    });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.status, 409);
  });
}

for (const raced of ["opened", "replied"] as const) {
  test(`toolSendEmail reports already sent when the email became ${raced} before the claim`, async () => {
    const tables = { emails: [emailRow("approved")] };
    const inner = db(tables);
    const sb = {
      ...inner,
      from(table: string) {
        const q = inner.from(table);
        if (table !== "emails") return q;
        const update = q.update;
        q.update = (patch: unknown) => {
          tables.emails[0].status = raced;
          return update(patch);
        };
        return q;
      },
    };
    let sesCalled = false;
    const r = await toolSendEmail(
      { email_id: "e1" },
      { sb: sb as never, appUrl: "https://app.test", send: async () => { sesCalled = true; return { messageId: "nope" }; } },
    );
    assert.equal(r.success, true, r.summary);
    assert.deepEqual(r.data, { sent: true, already_sent: true });
    assert.equal(sesCalled, false);
    assert.equal(tables.emails[0].status, raced);
  });
}

for (const dbStatus of ["pending_approval", "opened"] as const) {
  test(`sendApprovedEmail only claims rows still approved (row is ${dbStatus})`, async () => {
    const tables = { emails: [emailRow(dbStatus)], message_events: [], contacts: [], agent_actions: [] };
    const r = await sendApprovedEmail({
      sb: db(tables) as never,
      tenantId: T,
      email: emailRow("approved") as EmailSendRow,
      actor,
      actorUserId: ACTOR_USER_ID,
      actorEmail: ACTOR_EMAIL,
      appUrl: "https://app.test",
    });
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.status, 409);
      assert.match(r.error, /already sending or was just sent/);
    }
    assert.equal(tables.emails[0].status, dbStatus, "claim must not overwrite a row that is no longer approved");
  });
}
