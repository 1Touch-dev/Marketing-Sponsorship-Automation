import { test } from "node:test";
import assert from "node:assert/strict";
import { completeObjectsFromArray } from "../lib/ai/loose-array";

test("a reply cut off in the last entry still gives the complete ones", () => {
  const cut = '{"brands":[{"name":"A","domain":"a.com"},{"name":"B \\"x\\" {y}","domain":"b.com"},{"name":"C","dom';
  const r = completeObjectsFromArray<{ name: string }>(cut, "brands");
  assert.deepEqual(r.map((x) => x.name), ["A", 'B "x" {y}']);
});
test("nothing to read gives an empty list", () => {
  assert.deepEqual(completeObjectsFromArray("no json", "brands"), []);
  assert.deepEqual(completeObjectsFromArray('{"brands": []}', "brands"), []);
});
