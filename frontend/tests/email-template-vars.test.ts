import test from "node:test";
import assert from "node:assert/strict";
import { replaceTemplateVariables } from "../lib/email/template-engine";

const emptyContact = {
  company_name: "Acme",
  contact_name: "",
  contact_title: "",
  proposal_summary: "summary",
  proposal_link: "https://example.com/p",
  sender_name: "Ana",
  sender_title: "Gerente",
};

test("replaceTemplateVariables drops space before comma when contact_name is empty", () => {
  const out = replaceTemplateVariables("Prezado(a) {{contact_name}},", emptyContact);
  assert.equal(out, "Prezado(a),");
});

test("replaceTemplateVariables keeps a named greeting intact", () => {
  const out = replaceTemplateVariables("Prezado(a) {{contact_name}},", {
    ...emptyContact,
    contact_name: "Bruno",
  });
  assert.equal(out, "Prezado(a) Bruno,");
});

test("replaceTemplateVariables does not collapse CSS spacing", () => {
  const html = `<style>.card .title{margin:0 .5em}</style><p>Prezado(a) {{contact_name}},</p>`;
  const out = replaceTemplateVariables(html, emptyContact);
  assert.match(out, /\.card \.title/);
  assert.match(out, /margin:0 \.5em/);
  assert.match(out, /Prezado\(a\),/);
});
