import { test } from "node:test";
import assert from "node:assert/strict";
import { packageBlock } from "../lib/campaigns/package-block";

test("the package reaches the proposal prompt, included items only", () => {
  const b = packageBlock([{ name: "Stadium Naming Rights", quantity: 1, included: true }, { name: "LED", quantity: 3, included: false }, { name: " Backdrop ", quantity: 2 }]);
  assert.match(b!, /Stadium Naming Rights × 1/);
  assert.match(b!, /Backdrop × 2/);
  assert.doesNotMatch(b!, /LED/);
  assert.equal(packageBlock([]), null);
});
