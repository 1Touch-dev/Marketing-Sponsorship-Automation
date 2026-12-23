/**
 * Email A/B wave / guard tests with fake DB + injectable mail sender.
 * EAB-03 stop midway
 * EAB-04 suppressed after split
 * EAB-05 re-run after crash (no double send)
 * EAB-06 unapproved blocked
 * EAB-07 non-approver blocked
 */
import test from "node:test";
import assert from "node:assert/strict";
import { db } from "./helpers/fake-db";
import { materializeEmail, runWaveAll, runWaveBatch, STALE_SENDING_MS } from "../lib/email-ab/wave";
import {
  assertCanPickWinner,
  assertCanStop,
  assertIsApprover,
  assertTestWaveSendable,
  assertTestWaveTerminalForWinner,
} from "../lib/email-ab/guards";
import {
  applyFirstNameMerge,
  FALLBACK_FIRST_NAME,
  parseRecipientPaste,
  unresolvedExcludingMergeTokens,
} from "../lib/email-ab/merge";
import { computeAbMetrics } from "../lib/email-ab/metrics";
import type { Actor } from "../lib/identity/actor";
import type { SendApprovedResult } from "../lib/mail/send-approved";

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

function seedTest(tables: Record<string, any[]>, extra: Partial<{ stop: string | null; approved: string | null }> = {}) {
  const testId = "ab-test-1";
  tables.email_ab_tests = [
    {
      id: testId,
      tenant_id: T,
      status: "test_approved",
      test_approved_at: extra.approved === null ? null : (extra.approved ?? "2026-01-01T00:00:00Z"),
      stop_requested_at: extra.stop ?? null,
      subject_a: "Hello A",
      body_a: "<p>Hi {{nome}}</p><a href=\"https://example.com\">x</a>",
      subject_b: "Hello B",
      body_b: "<p>Hi B</p>",
      winner: null,
      started_at: null,
    },
  ];
  return testId;
}

test("materializeEmail never resets sending → approved", async () => {
  const tables: Record<string, any[]> = {
    emails: [
      {
        id: "email-1",
        tenant_id: T,
        status: "sending",
        status_reason: "Send unconfirmed",
        recipient: "a@t.com",
        subject: "x",
        body_html: "<p>x</p>",
      },
    ],
  };
  const sb = db(tables);
  const result = await materializeEmail(sb, {
    tenantId: T,
    testId: "t1",
    assignment: { id: "asg-1", email: "a@t.com", email_id: "email-1", variant: "A", wave: "test" },
    test: { subject_a: "A", body_a: "a", subject_b: "B", body_b: "b" },
    appUrl: "https://app.test",
    actorUserId: ACTOR_USER_ID,
    actorEmail: ACTOR_EMAIL,
  });
  assert.ok("email" in result);
  assert.equal(result.email.status, "sending");
  assert.equal(tables.emails[0].status, "sending");
});

test("materializeEmail only promotes draft/pending_approval", async () => {
  const tables: Record<string, any[]> = {
    emails: [
      { id: "email-2", tenant_id: T, status: "draft", recipient: "a@t.com", subject: "x", body_html: "<p>x</p>" },
    ],
  };
  const sb = db(tables);
  const result = await materializeEmail(sb, {
    tenantId: T,
    testId: "t1",
    assignment: { id: "asg-1", email: "a@t.com", email_id: "email-2", variant: "A", wave: "test" },
    test: { subject_a: "A", body_a: "a", subject_b: "B", body_b: "b" },
    appUrl: "https://app.test",
    actorUserId: ACTOR_USER_ID,
    actorEmail: ACTOR_EMAIL,
  });
  assert.ok("email" in result);
  assert.equal(result.email.status, "approved");
  assert.equal(tables.emails[0].status, "approved");
});

test("materializeEmail leaves created_by unset; stamps campaign_id in metadata", async () => {
  const tables: Record<string, any[]> = { emails: [], contacts: [] };
  const sb = db(tables);
  const campA = "00000000-0000-4000-8000-0000000000a1";
  const campB = "00000000-0000-4000-8000-0000000000b2";
  const result = await materializeEmail(sb, {
    tenantId: T,
    testId: "ab-test-1",
    assignment: {
      id: "asg-new",
      email: "new@t.com",
      variant: "A",
      wave: "test",
      first_name: "Ana",
    },
    test: {
      subject_a: "Hello A",
      body_a: "<p>Hi Ana</p>",
      subject_b: "Hello B",
      body_b: "<p>Hi B</p>",
      campaign_a_id: campA,
      campaign_b_id: campB,
    },
    appUrl: "https://app.test",
    actorUserId: ACTOR_USER_ID,
    actorEmail: ACTOR_EMAIL,
  });
  assert.ok("email" in result, `expected email row, got ${JSON.stringify(result)}`);
  assert.equal(tables.emails.length, 1);
  assert.equal(tables.emails[0].created_by, undefined);
  assert.equal(tables.emails[0].metadata?.created_by_user_id, ACTOR_USER_ID);
  assert.equal(tables.emails[0].metadata?.created_by_email, ACTOR_EMAIL);
  assert.equal(tables.emails[0].metadata?.campaign_id, campA);
});

test("EAB-06 unapproved send blocked", () => {
  const g = assertTestWaveSendable({ status: "draft", test_approved_at: null });
  assert.equal(g.ok, false);
  if (!g.ok) assert.equal(g.code, "unapproved");
});

test("EAB-07 non-approver blocked", () => {
  assert.equal(assertIsApprover("sales_rep").ok, false);
  assert.equal(assertIsApprover("admin").ok, true);
  assert.equal(assertIsApprover("approver").ok, true);
});

test("stop refused when completed", () => {
  const g = assertCanStop({ status: "completed" });
  assert.equal(g.ok, false);
  if (!g.ok) assert.equal(g.code, "already_completed");
});

test("pick-winner refused while queued remain", () => {
  const g = assertTestWaveTerminalForWinner([
    { status: "sent" },
    { status: "queued" },
  ]);
  assert.equal(g.ok, false);
  if (!g.ok) assert.equal(g.code, "test_wave_incomplete");
});

test("EAB-03 stop midway cancels remaining queued", async () => {
  const tables: Record<string, any[]> = { emails: [], contacts: [] };
  const testId = seedTest(tables);
  tables.email_ab_assignments = [
    { id: "a1", tenant_id: T, ab_test_id: testId, email: "1@t.com", variant: "A", wave: "test", status: "queued", attempt_count: 0, created_at: "2026-01-01T00:00:01Z" },
    { id: "a2", tenant_id: T, ab_test_id: testId, email: "2@t.com", variant: "B", wave: "test", status: "queued", attempt_count: 0, created_at: "2026-01-01T00:00:02Z" },
    { id: "a3", tenant_id: T, ab_test_id: testId, email: "3@t.com", variant: "A", wave: "test", status: "queued", attempt_count: 0, created_at: "2026-01-01T00:00:03Z" },
  ];
  const sb = db(tables);
  let sends = 0;
  const sendFn = async () => {
    sends += 1;
    // After first send, request stop (race with in-progress batch).
    tables.email_ab_tests[0].stop_requested_at = new Date().toISOString();
    return {
      ok: true,
      data: null,
      provider_message_id: `m-${sends}`,
      provider_message_id_raw: null,
      pipedrive_activity_id: null,
      pipedrive_warning: null,
      delivery: null,
    } satisfies SendApprovedResult;
  };

  const summary = await runWaveBatch({
    sb,
    tenantId: T,
    testId,
    wave: "test",
    actor,
    actorUserId: ACTOR_USER_ID,
    actorEmail: ACTOR_EMAIL,
    appUrl: "https://app.test",
    limit: 10,
    sendFn,
  });

  assert.equal(summary.stopped, true);
  assert.ok(summary.sent >= 1);
  const cancelled = tables.email_ab_assignments.filter((a) => a.status === "cancelled");
  assert.ok(cancelled.length >= 1, "remaining queued should be cancelled");
  assert.equal(tables.email_ab_tests[0].status, "stopped");
});

test("EAB-04 suppressed after split → skipped", async () => {
  const tables: Record<string, any[]> = { emails: [], contacts: [] };
  const testId = seedTest(tables);
  tables.email_ab_assignments = [
    { id: "a1", tenant_id: T, ab_test_id: testId, email: "suppressed@t.com", variant: "A", wave: "test", status: "queued", attempt_count: 0, created_at: "2026-01-01T00:00:01Z" },
  ];
  const sb = db(tables);
  const summary = await runWaveBatch({
    sb,
    tenantId: T,
    testId,
    wave: "test",
    actor,
    actorUserId: ACTOR_USER_ID,
    actorEmail: ACTOR_EMAIL,
    appUrl: "https://app.test",
    limit: 5,
    sendFn: async () => ({
      ok: false,
      status: 409,
      error: "Do not contact",
      code: "suppressed_email",
    }),
  });
  assert.equal(summary.skipped, 1);
  assert.equal(tables.email_ab_assignments[0].status, "skipped");
  assert.equal(summary.sent, 0);
});

test("EAB-05 crash re-run: already-sent email is not sent again", async () => {
  const tables: Record<string, any[]> = { contacts: [] };
  const testId = seedTest(tables);
  tables.emails = [
    {
      id: "email-sent",
      tenant_id: T,
      status: "sent",
      sent_at: "2026-01-01T00:00:00Z",
      recipient: "1@t.com",
      subject: "Hello A",
      body_html: "<p>Hi</p>",
    },
  ];
  tables.email_ab_assignments = [
    {
      id: "a1",
      tenant_id: T,
      ab_test_id: testId,
      email: "1@t.com",
      variant: "A",
      wave: "test",
      status: "queued",
      email_id: "email-sent",
      attempt_count: 1,
      created_at: "2026-01-01T00:00:01Z",
    },
  ];
  const sb = db(tables);
  let sends = 0;
  const summary = await runWaveBatch({
    sb,
    tenantId: T,
    testId,
    wave: "test",
    actor,
    actorUserId: ACTOR_USER_ID,
    actorEmail: ACTOR_EMAIL,
    appUrl: "https://app.test",
    limit: 5,
    sendFn: async () => {
      sends += 1;
      return {
        ok: true,
        data: null,
        provider_message_id: "x",
        provider_message_id_raw: null,
        pipedrive_activity_id: null,
        pipedrive_warning: null,
        delivery: null,
      };
    },
  });
  assert.equal(sends, 0, "must not call SES again for already-sent email");
  assert.equal(summary.sent, 1);
  assert.equal(tables.email_ab_assignments[0].status, "sent");
});

for (const delivered of ["opened", "replied"] as const) {
  test(`EAB-05 crash re-run: ${delivered} email is not sent again`, async () => {
    const tables: Record<string, any[]> = { contacts: [] };
    const testId = seedTest(tables);
    tables.emails = [
      {
        id: `email-${delivered}`,
        tenant_id: T,
        status: delivered,
        sent_at: "2026-01-01T00:00:00Z",
        recipient: "1@t.com",
        subject: "Hello A",
        body_html: "<p>Hi</p>",
      },
    ];
    tables.email_ab_assignments = [
      {
        id: "a1",
        tenant_id: T,
        ab_test_id: testId,
        email: "1@t.com",
        variant: "A",
        wave: "test",
        status: "queued",
        email_id: `email-${delivered}`,
        attempt_count: 1,
        created_at: "2026-01-01T00:00:01Z",
      },
    ];
    const sb = db(tables);
    let sends = 0;
    const summary = await runWaveBatch({
      sb,
      tenantId: T,
      testId,
      wave: "test",
      actor,
      actorUserId: ACTOR_USER_ID,
      actorEmail: ACTOR_EMAIL,
      appUrl: "https://app.test",
      limit: 5,
      sendFn: async () => {
        sends += 1;
        return { ok: false, status: 409, error: "Email already sent" };
      },
    });
    assert.equal(sends, 0, `must not call SES again for ${delivered} email`);
    assert.equal(summary.sent, 1);
    assert.equal(summary.failed, 0);
    assert.equal(tables.email_ab_assignments[0].status, "sent");
    assert.equal(tables.emails[0].status, delivered, "email status must not be rewritten");
  });

  test(`materializeEmail returns a ${delivered} row unchanged`, async () => {
    const tables: Record<string, any[]> = {
      emails: [{ id: "email-d", tenant_id: T, status: delivered, recipient: "a@t.com", subject: "x", body_html: "<p>x</p>" }],
    };
    const result = await materializeEmail(db(tables), {
      tenantId: T,
      testId: "t1",
      assignment: { id: "asg-1", email: "a@t.com", email_id: "email-d", variant: "A", wave: "test" },
      test: { subject_a: "A", body_a: "a", subject_b: "B", body_b: "b" },
      appUrl: "https://app.test",
      actorUserId: ACTOR_USER_ID,
      actorEmail: ACTOR_EMAIL,
    });
    assert.ok("email" in result);
    assert.equal(result.email.status, delivered);
    assert.equal(tables.emails[0].status, delivered);
  });
}

test("create-time placeholder allowlist keeps {{nome}} but rejects {{company}}", () => {
  assert.deepEqual(unresolvedExcludingMergeTokens("Hi {{nome}}"), []);
  assert.deepEqual(unresolvedExcludingMergeTokens("Hi [Nome]"), []);
  assert.ok(unresolvedExcludingMergeTokens("Hi {{company}}").includes("{{company}}"));
});

test("first-name merge replaces tokens", () => {
  assert.equal(applyFirstNameMerge("Olá {{nome}}", "Ana"), "Olá Ana");
  assert.equal(applyFirstNameMerge("Hi [Nome]", "Bob"), "Hi Bob");
});

test("complaints counted separately from unsubscribes", () => {
  const m = computeAbMetrics({
    emails: [
      { ab_variant: "A", status: "sent", sent_at: "2026-01-01", opened_at: null, clicked_at: null, replied_at: null },
    ],
    assignments: [],
    unsubEmailsByVariant: { A: ["a@t.com"] },
    complaintEmailsByVariant: { A: ["a@t.com", "b@t.com"] },
    replySyncRan: true,
    subjectBodyByVariant: { A: { body_html: "<p>x</p>" }, B: { body_html: "<p>x</p>" } },
  });
  assert.equal(m.A.unsubscribed, 1);
  assert.equal(m.A.complained, 2);
});

test("stale reclaim window constant still 15m", () => {
  assert.equal(STALE_SENDING_MS, 15 * 60 * 1000);
});

test("pick-winner locked after winner_approved_at", () => {
  const g = assertCanPickWinner({ winner_approved_at: "2026-01-02T00:00:00Z" });
  assert.equal(g.ok, false);
  if (!g.ok) assert.equal(g.code, "winner_locked");
  assert.equal(assertCanPickWinner({ winner_approved_at: null }).ok, true);
});

test("parseRecipientPaste supports email and email,FirstName per line", () => {
  const rows = parseRecipientPaste(
    "a@t.com,Ana\nb@t.com\tc@wrong\nd@t.com\n",
  );
  // "b@t.com\tc@wrong" → email b@t.com, first_name c@wrong (tab sep) — odd but valid parse
  assert.equal(rows[0].email, "a@t.com");
  assert.equal(rows[0].first_name, "Ana");
  assert.equal(rows.find((r) => r.email === "d@t.com")?.first_name, null);
  const withTab = parseRecipientPaste("x@t.com\tBob");
  assert.equal(withTab[0].first_name, "Bob");
});

test("fallback first name is 'você'", () => {
  assert.equal(FALLBACK_FIRST_NAME, "você");
  assert.equal(applyFirstNameMerge("Olá {{nome}}", FALLBACK_FIRST_NAME), "Olá você");
});

test("successful send clears prior skip_reason", async () => {
  const tables: Record<string, any[]> = { emails: [], contacts: [] };
  const testId = seedTest(tables);
  tables.email_ab_assignments = [
    {
      id: "a1",
      tenant_id: T,
      ab_test_id: testId,
      email: "1@t.com",
      variant: "A",
      wave: "test",
      status: "queued",
      skip_reason: "send_unconfirmed",
      attempt_count: 1,
      created_at: "2026-01-01T00:00:01Z",
    },
  ];
  const sb = db(tables);
  const summary = await runWaveBatch({
    sb,
    tenantId: T,
    testId,
    wave: "test",
    actor,
    actorUserId: ACTOR_USER_ID,
    actorEmail: ACTOR_EMAIL,
    appUrl: "https://app.test",
    limit: 5,
    sendFn: async () => ({
      ok: true,
      data: null,
      provider_message_id: "m-1",
      provider_message_id_raw: null,
      pipedrive_activity_id: null,
      pipedrive_warning: null,
      delivery: null,
    }),
  });
  assert.equal(summary.sent, 1);
  assert.equal(tables.email_ab_assignments[0].status, "sent");
  assert.equal(tables.email_ab_assignments[0].skip_reason, null);
});

test("runWaveAll respects maxSend cap", async () => {
  const tables: Record<string, any[]> = { emails: [], contacts: [] };
  const testId = seedTest(tables);
  tables.email_ab_assignments = Array.from({ length: 5 }, (_, i) => ({
    id: `a${i}`,
    tenant_id: T,
    ab_test_id: testId,
    email: `${i}@t.com`,
    variant: i % 2 === 0 ? "A" : "B",
    wave: "test",
    status: "queued",
    attempt_count: 0,
    created_at: `2026-01-01T00:00:0${i}Z`,
  }));
  const sb = db(tables);
  let sends = 0;
  const summary = await runWaveAll({
    sb,
    tenantId: T,
    testId,
    wave: "test",
    actor,
    actorUserId: ACTOR_USER_ID,
    actorEmail: ACTOR_EMAIL,
    appUrl: "https://app.test",
    limit: 10,
    maxSend: 2,
    sendFn: async () => {
      sends += 1;
      return {
        ok: true,
        data: null,
        provider_message_id: `m-${sends}`,
        provider_message_id_raw: null,
        pipedrive_activity_id: null,
        pipedrive_warning: null,
        delivery: null,
      };
    },
  });
  assert.equal(summary.attempted, 2);
  assert.equal(summary.capped, true);
  assert.ok(summary.remaining_queued >= 3);
});
