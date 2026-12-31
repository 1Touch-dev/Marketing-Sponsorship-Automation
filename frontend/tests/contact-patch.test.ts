import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeContactPatch } from "../lib/contacts/patch";

test("only editable fields are passed on; company, tenant and internal columns are dropped", () => {
  const r = sanitizeContactPatch({ title: " CMO ", company_id: "x", tenant_id: "y", id: "z", created_at: "now" });
  assert.deepEqual(r, { ok: true, update: { title: "CMO" } });
});

test("an email must look like an email and is lowercased", () => {
  assert.equal(sanitizeContactPatch({ email: "not-an-email" }).ok, false);
  assert.deepEqual(sanitizeContactPatch({ email: " Maria@Empresa.com.br " }), { ok: true, update: { email: "maria@empresa.com.br" } });
});

test("seniority and confidence are checked; blanks clear the field", () => {
  assert.equal(sanitizeContactPatch({ seniority: "king" }).ok, false);
  assert.deepEqual(sanitizeContactPatch({ seniority: "C-Level", confidence: 80.4, phone: "" }), { ok: true, update: { seniority: "c_level", confidence: 80, phone: null } });
  assert.equal(sanitizeContactPatch({ confidence: 140 }).ok, false);
});

test("an empty or non-object body is refused", () => {
  assert.equal(sanitizeContactPatch({}).ok, false);
  assert.equal(sanitizeContactPatch({ company_id: "x" }).ok, false);
  assert.equal(sanitizeContactPatch(null).ok, false);
  assert.equal(sanitizeContactPatch([1]).ok, false);
});
