import { test } from "node:test";
import assert from "node:assert/strict";
import { safeReturnPath } from "../lib/auth/return-path";

test("return path", () => {
  assert.equal(safeReturnPath("/proposals"), "/proposals");
  assert.equal(safeReturnPath("%2Fproposals"), "/proposals");
  assert.equal(safeReturnPath("%252Fproposals"), "/proposals");
  assert.equal(safeReturnPath(null), "/");
  assert.equal(safeReturnPath("//evil.com"), "/");
  assert.equal(safeReturnPath("https://evil.com"), "/");
  assert.equal(safeReturnPath("/login"), "/");
  assert.equal(safeReturnPath("%E0%A4%A"), "/");
});
