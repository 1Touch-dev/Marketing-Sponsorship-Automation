/**
 * Email A/B unit tests + documented E2E case IDs (simulator / throwaways only):
 * EAB-01 odd list exact split
 * EAB-02 single recipient → A only
 * EAB-03 stop midway
 * EAB-04 suppressed after split → skipped at send
 * EAB-05 re-run after crash (stale sending reclaim)
 * EAB-06 unapproved send blocked
 * EAB-07 non-approver blocked
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  dedupeRecipients,
  exactAbCounts,
  planAssignments,
  seededShuffle,
} from "../lib/email-ab/assign";
import { bodyHasLinks, computeAbMetrics } from "../lib/email-ab/metrics";
import { MIN_SENT_FOR_SUGGEST, suggestWinner } from "../lib/email-ab/winner";
import { STALE_SENDING_MS } from "../lib/email-ab/wave";

test("EAB-02 / exactAbCounts: single recipient → A only", () => {
  assert.deepEqual(exactAbCounts(1, 50), { nA: 1, nB: 0 });
});

test("EAB-01 / exactAbCounts: odd 3 → 2A + 1B at 50%", () => {
  assert.deepEqual(exactAbCounts(3, 50), { nA: 2, nB: 1 });
});

test("exactAbCounts: remaining≥2 keeps both sides when percent in (0,100)", () => {
  assert.deepEqual(exactAbCounts(2, 50), { nA: 1, nB: 1 });
  assert.deepEqual(exactAbCounts(2, 1), { nA: 1, nB: 1 });
  assert.deepEqual(exactAbCounts(2, 99), { nA: 1, nB: 1 });
});

test("dedupe is case-insensitive and keeps first", () => {
  const d = dedupeRecipients([
    { email: "A@Club.com", company_id: "1" },
    { email: "a@club.com", company_id: "2" },
    { email: " b@x.com " },
  ]);
  assert.equal(d.length, 2);
  assert.equal(d[0].email, "a@club.com");
  assert.equal(d[0].company_id, "1");
  assert.equal(d[1].email, "b@x.com");
});

test("seededShuffle is deterministic for the same seed", () => {
  const items = [1, 2, 3, 4, 5];
  assert.deepEqual(seededShuffle(items, "test-id"), seededShuffle(items, "test-id"));
});

test("planAssignments: holdout floor + no person in both waves/variants", () => {
  const emails = ["a@t.com", "b@t.com", "c@t.com", "d@t.com", "e@t.com"];
  const plans = planAssignments({
    testId: "00000000-0000-0000-0000-000000000099",
    recipients: emails.map((email) => ({ email })),
    percentA: 50,
    holdoutPct: 20, // floor(5*0.2)=1 holdout
  });
  assert.equal(plans.length, 5);
  const holdout = plans.filter((p) => p.wave === "holdout");
  const testWave = plans.filter((p) => p.wave === "test");
  assert.equal(holdout.length, 1);
  assert.equal(holdout[0].variant, null);
  assert.equal(testWave.length, 4);
  const addrs = new Set(plans.map((p) => p.email));
  assert.equal(addrs.size, 5);
  const a = testWave.filter((p) => p.variant === "A").length;
  const b = testWave.filter((p) => p.variant === "B").length;
  assert.equal(a + b, 4);
  assert.ok(a >= 1 && b >= 1);
});

test("planAssignments EAB-01 style: 3 people holdout 0 → 2A+1B", () => {
  const plans = planAssignments({
    testId: "seed-odd",
    recipients: ["1@t.com", "2@t.com", "3@t.com"].map((email) => ({ email })),
    percentA: 50,
    holdoutPct: 0,
  });
  assert.equal(plans.filter((p) => p.variant === "A").length, 2);
  assert.equal(plans.filter((p) => p.variant === "B").length, 1);
});

test("metrics: reply sync not run → display string; no links → no links", () => {
  const m = computeAbMetrics({
    emails: [
      {
        ab_variant: "A",
        status: "sent",
        sent_at: "2026-01-01",
        opened_at: null,
        clicked_at: null,
        replied_at: null,
        body_html: "<p>hi</p>",
      },
    ],
    assignments: [],
    replySyncRan: false,
    subjectBodyByVariant: {
      A: { body_html: "<p>hi</p>", body_text: "hi" },
      B: { body_html: "<p>hi</p>", body_text: "hi" },
    },
  });
  assert.equal(m.A.reply_display, "sync not run yet");
  assert.equal(m.A.click_display, "no links");
  assert.ok(m.A.open_display.includes("indicative"));
});

test("bodyHasLinks detects http and tracked click urls", () => {
  assert.equal(bodyHasLinks('<a href="https://x.com">x</a>', null), true);
  assert.equal(bodyHasLinks('<a href="/api/emails/1/click?url=x">x</a>', null), true);
  assert.equal(bodyHasLinks("<p>plain</p>", "no url"), false);
});

test(`suggestWinner requires ${MIN_SENT_FOR_SUGGEST}+ sent per variant`, () => {
  const base = computeAbMetrics({
    emails: Array.from({ length: 19 }, (_, i) => ({
      ab_variant: i % 2 === 0 ? "A" : "B",
      status: "sent",
      sent_at: "2026-01-01",
      opened_at: null,
      clicked_at: null,
      replied_at: i < 2 ? "2026-01-02" : null,
    })),
    assignments: [],
    replySyncRan: true,
    subjectBodyByVariant: {
      A: { body_html: '<a href="https://x.com">x</a>' },
      B: { body_html: '<a href="https://x.com">x</a>' },
    },
  });
  const s = suggestWinner(base);
  assert.equal(s.canSuggest, false);
});

test("suggestWinner picks higher reply rate at 20+", () => {
  const emails = [
    ...Array.from({ length: 20 }, () => ({
      ab_variant: "A" as const,
      status: "sent",
      sent_at: "2026-01-01",
      opened_at: null,
      clicked_at: null,
      replied_at: "2026-01-02",
    })),
    ...Array.from({ length: 20 }, () => ({
      ab_variant: "B" as const,
      status: "sent",
      sent_at: "2026-01-01",
      opened_at: null,
      clicked_at: null,
      replied_at: null as string | null,
    })),
  ];
  const m = computeAbMetrics({
    emails,
    assignments: [],
    replySyncRan: true,
    subjectBodyByVariant: {
      A: { body_html: '<a href="https://x.com">x</a>' },
      B: { body_html: '<a href="https://x.com">x</a>' },
    },
  });
  const s = suggestWinner(m);
  assert.equal(s.canSuggest, true);
  assert.equal(s.suggested, "A");
});

test("EAB-05 stale reclaim window is 15 minutes", () => {
  assert.equal(STALE_SENDING_MS, 15 * 60 * 1000);
});
