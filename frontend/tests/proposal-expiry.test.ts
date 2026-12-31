import { test } from "node:test";
import assert from "node:assert/strict";
import { isExpired } from "../lib/proposals/expiry";

test("expiry", () => {
  const now = Date.parse("2026-12-31T12:00:00Z");
  assert.equal(isExpired("2026-12-20T00:00:00Z", now), true);
  assert.equal(isExpired("2027-01-20T00:00:00Z", now), false);
  assert.equal(isExpired(null, now), false);
  assert.equal(isExpired("not a date", now), false);
});
