import test from "node:test";
import assert from "node:assert/strict";
import {
  getProposalInterests,
  getRecentProposalInterests,
  hojeInterestsSince,
  HOJE_INTEREST_MAX_AGE_DAYS,
} from "../lib/proposals/engagement";

type Call = { method: string; args: unknown[] };

/** A fake Supabase client: records the query chain and resolves to the given result when awaited. */
function fakeSb(result: { data: unknown; error: { message?: string; code?: string } | null }) {
  const calls: Call[] = [];
  const chain: Record<string, unknown> = {};
  for (const method of ["from", "select", "eq", "gte", "order", "limit"]) {
    chain[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      return chain;
    };
  }
  chain.then = (resolve: (v: unknown) => unknown) => resolve(result);
  return { sb: chain as never, calls };
}

const row = (over: Record<string, unknown> = {}) => ({
  id: "i1",
  proposal_id: "p1",
  contact_name: "Bea",
  contact_email: "bea@sponsor.test",
  contact_phone: "+55 41 99999-0000",
  company: "Sponsor SA",
  message: "Line one\nLine two",
  variant: "B",
  created_at: "2026-12-20T10:00:00Z",
  ...over,
});

test("getProposalInterests is scoped to tenant and proposal, newest first, and keeps phone and message", async () => {
  const { sb, calls } = fakeSb({ data: [row()], error: null });
  const out = await getProposalInterests(sb, "tenant-1", "p1");
  assert.equal(out.length, 1);
  assert.equal(out[0].contact_phone, "+55 41 99999-0000");
  assert.equal(out[0].message, "Line one\nLine two");
  assert.equal(out[0].variant, "B");
  assert.ok(calls.some((c) => c.method === "from" && c.args[0] === "proposal_interests"));
  assert.ok(calls.some((c) => c.method === "eq" && c.args[0] === "tenant_id" && c.args[1] === "tenant-1"));
  assert.ok(calls.some((c) => c.method === "eq" && c.args[0] === "proposal_id" && c.args[1] === "p1"));
  const order = calls.find((c) => c.method === "order");
  assert.deepEqual(order?.args, ["created_at", { ascending: false }]);
  assert.equal(calls.find((c) => c.method === "limit")?.args[0], 50);
});

test("getProposalInterests normalises an unknown variant to null", async () => {
  const { sb } = fakeSb({ data: [row({ variant: "Z" }), row({ id: "i2", variant: null })], error: null });
  const out = await getProposalInterests(sb, "t", "p1");
  assert.deepEqual(out.map((r) => r.variant), [null, null]);
});

test("getProposalInterests returns [] on an error, including a missing table", async () => {
  assert.deepEqual(await getProposalInterests(fakeSb({ data: null, error: { message: "boom" } }).sb, "t", "p"), []);
  assert.deepEqual(await getProposalInterests(fakeSb({ data: null, error: { code: "42P01", message: 'relation "proposal_interests" does not exist' } }).sb, "t", "p"), []);
});

test("hojeInterestsSince is seven days back", () => {
  assert.equal(HOJE_INTEREST_MAX_AGE_DAYS, 7);
  const now = new Date("2026-12-21T12:00:00Z");
  assert.equal(hojeInterestsSince(now), "2026-12-14T12:00:00.000Z");
});

test("getRecentProposalInterests is tenant-scoped, windowed, and exposes the joined title but no contact details", async () => {
  const { sb, calls } = fakeSb({
    data: [{ ...row(), proposals: { title: "Cota Ouro" } }, { ...row({ id: "i2" }), proposals: [{ title: "Cota Prata" }] }, { ...row({ id: "i3" }), proposals: null }],
    error: null,
  });
  const { rows, error } = await getRecentProposalInterests(sb, "tenant-1", "2026-12-14T00:00:00.000Z");
  assert.equal(error, null);
  assert.deepEqual(rows.map((r) => r.proposal_title), ["Cota Ouro", "Cota Prata", null]);
  for (const r of rows) {
    assert.ok(!("contact_phone" in r) && !("contact_email" in r) && !("message" in r));
  }
  assert.ok(calls.some((c) => c.method === "eq" && c.args[0] === "tenant_id" && c.args[1] === "tenant-1"));
  assert.ok(calls.some((c) => c.method === "gte" && c.args[0] === "created_at" && c.args[1] === "2026-12-14T00:00:00.000Z"));
  assert.equal(calls.find((c) => c.method === "limit")?.args[0], 8);
});

test("getRecentProposalInterests gives an empty list and no error when the table is missing, an error otherwise", async () => {
  const missing = await getRecentProposalInterests(fakeSb({ data: null, error: { code: "42P01", message: "does not exist" } }).sb, "t", "x");
  assert.deepEqual(missing, { rows: [], error: null });
  const failed = await getRecentProposalInterests(fakeSb({ data: null, error: { message: "connection reset" } }).sb, "t", "x");
  assert.deepEqual(failed.rows, []);
  assert.equal(failed.error, "connection reset");
});
