import { test } from "node:test";
import assert from "node:assert/strict";
import { keyForBody } from "../lib/idempotency/client-key";

test("the same request keeps its key, a corrected request gets a new one", () => {
  let n = 0;
  const make = () => `k${++n}`;
  const first = keyForBody({ key: "k0", body: null }, "A", make);
  assert.deepEqual(first, { key: "k0", body: "A" });
  assert.equal(keyForBody(first, "A", make).key, "k0");
  assert.equal(keyForBody(first, "B", make).key, "k1");
});
