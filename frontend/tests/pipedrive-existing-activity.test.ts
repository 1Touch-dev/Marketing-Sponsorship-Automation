import { test } from "node:test";
import assert from "node:assert/strict";
import { existingPipedriveActivity } from "../lib/pipedrive/email";

test("an email approved earlier already has its Pipedrive activity", () => {
  assert.equal(existingPipedriveActivity({ pipedrive_activity_id: 2734 }), 2734);
  assert.equal(existingPipedriveActivity({ pipedrive_activity_id: "2734" }), 2734);
  assert.equal(existingPipedriveActivity({ pipedrive_activity_id: null }), null);
  assert.equal(existingPipedriveActivity(null), null);
  assert.equal(existingPipedriveActivity({}), null);
});
