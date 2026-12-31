import { test } from "node:test";
import assert from "node:assert/strict";
import { campaignStatusForDecision } from "../lib/campaigns/queue-decision";

test("approving a campaign in the queue stores a status the database accepts", () => {
  assert.equal(campaignStatusForDecision("approved"), "active");
  assert.equal(campaignStatusForDecision("rejected"), "archived");
});

test("anything else is refused", () => {
  for (const v of ["draft", "active", "", undefined, null, 5, "toString", "__proto__"]) assert.equal(campaignStatusForDecision(v), null);
});
