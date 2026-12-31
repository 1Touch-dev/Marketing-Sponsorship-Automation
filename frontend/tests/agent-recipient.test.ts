import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseRecipient } from "../lib/agents/recipient";

test("a saved contact beats a guessed address", () => {
  const r = chooseRecipient({}, [{ email: null }, { email: "ana@alfa.com", full_name: "Ana" }], "alfa.com");
  assert.deepEqual(r, { email: "ana@alfa.com", name: "Ana", guessed: false });
});
test("an address the agent found is kept, and with nothing else the generic address is used", () => {
  assert.equal(chooseRecipient({ email: "x@y.com" }, [{ email: "ana@alfa.com" }], "alfa.com").email, "x@y.com");
  assert.deepEqual(chooseRecipient({}, [], "alfa.com"), { email: "contato@alfa.com", name: null, guessed: true });
});
