import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutMarkdownMarks } from "../lib/text/plain-marks";

test("markdown marks are removed from plain text", () => {
  assert.equal(withoutMarkdownMarks("Uma **parceria forte** e __clara__."), "Uma parceria forte e clara.");
  assert.equal(withoutMarkdownMarks("sobra ** solta"), "sobra  solta");
});
