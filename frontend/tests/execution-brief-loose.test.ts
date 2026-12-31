import { test } from "node:test";
import assert from "node:assert/strict";
import { executionBriefSchema, looseText } from "../lib/ai/schemas";

test("a brief whose lists contain objects still validates", () => {
  const r = executionBriefSchema.safeParse({
    briefs: [{
      strategy_id: "s1", strategy_label: "Digital", estimated_duration: { weeks: 6 },
      estimated_cost_brl: { min: 10000, max: 20000 },
      resources_needed: [{ role: "Videographer", hours: 8 }, "Designer"],
      action_items: [{ title: "Briefing", description: "with marketing" }],
    }],
  });
  assert.equal(r.success, true);
  if (r.success) {
    assert.equal(r.data.briefs[0].resources_needed[0], "Videographer (hours: 8)");
    assert.equal(r.data.briefs[0].resources_needed[1], "Designer");
  }
});

test("looseText leaves strings alone", () => { assert.equal(looseText("x"), "x"); });
