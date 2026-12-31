import { test } from "node:test";
import assert from "node:assert/strict";
import { withViewToken } from "../lib/proposals/temporary-share";

function store() {
  const calls: string[] = [];
  return { calls, set: async (t: string) => { calls.push(`set:${t}`); }, clear: async (t: string) => { calls.push(`clear:${t}`); } };
}

test("an existing link is used and left alone", async () => {
  const s = store();
  assert.equal(await withViewToken("abc", s, async (t) => t), "abc");
  assert.deepEqual(s.calls, []);
});

test("with no link, one exists only while the work runs", async () => {
  const s = store();
  let used = "";
  await withViewToken(null, s, async (t) => { used = t; assert.deepEqual(s.calls, [`set:${t}`]); });
  assert.deepEqual(s.calls, [`set:${used}`, `clear:${used}`]);
});

test("the temporary link is removed even when the work fails", async () => {
  const s = store();
  await assert.rejects(withViewToken(undefined, s, async () => { throw new Error("render failed"); }), /render failed/);
  assert.equal(s.calls.length, 2);
  assert.ok(s.calls[1].startsWith("clear:"));
});
