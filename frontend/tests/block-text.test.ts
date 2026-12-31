import { test } from "node:test";
import assert from "node:assert/strict";
import { blockText } from "../lib/proposals/block-text";

test("text stays text, lists and objects become readable lines instead of crashing the editor", () => {
  assert.equal(blockText("hello"), "hello");
  assert.equal(blockText(null), "");
  assert.equal(blockText(["LED", { title: "Backdrop", description: "1 per match" }]), "- LED\n- Backdrop — 1 per match");
  assert.equal(typeof blockText([{ a: 1 }]).split, "function");
  assert.equal(blockText({ total: 5 }), "total: - 5");
});
