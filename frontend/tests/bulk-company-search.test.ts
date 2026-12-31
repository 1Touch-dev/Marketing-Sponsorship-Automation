import { test } from "node:test";
import assert from "node:assert/strict";
import { bulkCompanySearchParams, generatedProposalFields } from "../lib/proposals/bulk-company-search";

test("the company name search is sent as q, which is what /api/companies reads", () => {
  const p = bulkCompanySearchParams("  Alfa ", "");
  assert.equal(p.get("q"), "Alfa");
  assert.equal(p.get("search"), null);
  assert.equal(p.get("industry"), null);
  assert.equal(p.get("limit"), "50");
  assert.equal(bulkCompanySearchParams("", "Banking").get("industry"), "Banking");
  assert.equal(bulkCompanySearchParams("   ", "").get("q"), null);
});

test("a generated proposal is remembered by the proposal_id the API returns", () => {
  assert.deepEqual(generatedProposalFields({ proposal_id: "p1", title: "T" }), { proposal_id: "p1", proposal_title: "T" });
});
