import test from "node:test";
import assert from "node:assert/strict";
import { crmOnlyMarkedEmailsQuery, sesSentEmailsQuery } from "../lib/metrics/load";
import { recordEmailOpened } from "../lib/emails/opened";

type Call = { method: string; args: unknown[] };

/** Records every query-builder call; each `from()` starts a new recorded chain. */
function recorder() {
  const chains: Call[][] = [];
  const sb = {
    from(table: string) {
      const calls: Call[] = [{ method: "from", args: [table] }];
      chains.push(calls);
      const chain: Record<string, unknown> = {};
      for (const method of ["select", "update", "eq", "neq", "in", "is", "not", "gte"]) {
        chain[method] = (...args: unknown[]) => {
          calls.push({ method, args });
          return chain;
        };
      }
      chain.then = (resolve: (v: unknown) => unknown) => resolve({ data: null, error: null, count: 0 });
      return chain;
    },
  };
  return { sb, chains };
}

const has = (calls: Call[], method: string, ...args: unknown[]) =>
  calls.some((c) => c.method === method && args.every((a, i) => JSON.stringify(c.args[i]) === JSON.stringify(a)));

test("SES sent counts by send time and SES acceptance, not by current status, and leaves out bounces", () => {
  const { sb, chains } = recorder();
  sesSentEmailsQuery(sb, "tenant-1");
  const calls = chains[0];
  assert.ok(has(calls, "from", "emails"));
  assert.ok(has(calls, "eq", "tenant_id", "tenant-1"));
  assert.ok(has(calls, "not", "metadata->>provider_message_id", "is", null));
  assert.ok(has(calls, "not", "sent_at", "is", null));
  assert.ok(has(calls, "neq", "status", "bounced"));
  assert.ok(!calls.some((c) => c.method === "in" && c.args[0] === "status"), "no status allow-list, so replied rows stay counted");
});

test("CRM-only marked sent includes replied and requires no SES id", () => {
  const { sb, chains } = recorder();
  crmOnlyMarkedEmailsQuery(sb, "tenant-1");
  const calls = chains[0];
  assert.ok(has(calls, "eq", "tenant_id", "tenant-1"));
  assert.ok(has(calls, "in", "status", ["sent", "opened", "replied"]));
  assert.ok(has(calls, "is", "metadata->>provider_message_id", null));
});

test("opened and clicked chain onto the SES sent base", () => {
  const { sb, chains } = recorder();
  sesSentEmailsQuery(sb, "t").not("opened_at", "is", null);
  sesSentEmailsQuery(sb, "t").not("clicked_at", "is", null);
  assert.ok(has(chains[0], "not", "opened_at", "is", null) && has(chains[0], "neq", "status", "bounced"));
  assert.ok(has(chains[1], "not", "clicked_at", "is", null) && has(chains[1], "not", "sent_at", "is", null));
});

test("the open pixel records the first open on any status but only moves sent to opened", async () => {
  const { sb, chains } = recorder();
  await recordEmailOpened(sb, "tenant-1", "email-1", new Date("2026-12-22T10:00:00Z"));
  assert.equal(chains.length, 2);
  const [first, second] = chains;
  assert.ok(has(first, "update", { opened_at: "2026-12-22T10:00:00.000Z" }));
  assert.ok(has(first, "is", "opened_at", null));
  assert.ok(!first.some((c) => c.method === "eq" && c.args[0] === "status"), "first open time is kept even for a replied email");
  assert.ok(has(second, "update", { status: "opened" }));
  assert.ok(has(second, "eq", "status", "sent"), "a replied or bounced email keeps its status");
  for (const calls of [first, second]) {
    assert.ok(has(calls, "eq", "id", "email-1") && has(calls, "eq", "tenant_id", "tenant-1"));
  }
});
