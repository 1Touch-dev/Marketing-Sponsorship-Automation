import { test } from "node:test";
import assert from "node:assert/strict";
import { validMatchDate } from "../lib/matches/validate";

test("match dates", () => {
  assert.equal(validMatchDate("2027-01-15"), true);
  assert.equal(validMatchDate("2027-01-15T19:00:00Z"), true);
  for (const bad of ["2027-02-30", "tomorrow", "", null, 5, "15/01/2027"]) assert.equal(validMatchDate(bad), false);
});
