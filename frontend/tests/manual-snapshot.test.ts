import { test } from "node:test";
import assert from "node:assert/strict";
import { manualSnapshotRow } from "../lib/proposals/manual-snapshot";

test("a manual save is stored as the next version and names only columns the table has", () => {
  const row = manualSnapshotRow({ id: "p1", version: 3, content: { a: 1 }, content_md: "# x" }, "t1", "Manual save");
  assert.deepEqual(row, { tenant_id: "t1", proposal_id: "p1", version: 4, content: { a: 1 }, content_md: "# x", edit_reason: "Manual save" });
  assert.ok(!("title" in row));
});
