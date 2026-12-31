import { test } from "node:test";
import assert from "node:assert/strict";
import { sponsorRecap, internalKeys } from "../lib/portal/safe-view";

test("a recap for a sponsor carries the counts and no line with the club's owner email", () => {
  const issued = { id: "r1", contract_id: "c1", version: 1, issued_at: "2026-12-30", status: "issued", gap_count: 4, tenant_id: "t" };
  const content = {
    contract: { contract_number: "A-1", title: "Deal", start_date: "2027-01-01", end_date: "2027-12-31", internal_notes: "x" },
    commitments: { sold: 9, scheduled: 9, delivered: 1, evidenced: 0, accepted: 0, waived: 0, open: 8, overdue: 0, lines: [{ id: "o1", title: "T", owner_email: "staff@club.com", due_date: "2027-01-06" }] },
    measured: [{ label: "Reach", value: 10, unit: "views", source: "s", period: "p", cost: 5 }],
  };
  const out = sponsorRecap(issued, content);
  assert.deepEqual(internalKeys(out), []);
  assert.equal((out.commitments as Record<string, unknown>).sold, 9);
  assert.equal("lines" in (out.commitments as object), false);
  assert.equal(JSON.stringify(out).includes("staff@club.com"), false);
});
