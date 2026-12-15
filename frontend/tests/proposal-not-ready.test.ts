import assert from "node:assert/strict";
import test from "node:test";
import { NOT_FROZEN_SPONSOR_NOTICE } from "../components/proposals/proposal-not-ready";
import { UNFROZEN_SPONSOR_NOTICE } from "../lib/proposals/frozen";

test("unfrozen sponsor notice matches not-ready not_frozen copy", () => {
  assert.equal(UNFROZEN_SPONSOR_NOTICE, NOT_FROZEN_SPONSOR_NOTICE);
  assert.match(NOT_FROZEN_SPONSOR_NOTICE, /not been frozen/i);
  assert.match(NOT_FROZEN_SPONSOR_NOTICE, /not ready to share/i);
});
