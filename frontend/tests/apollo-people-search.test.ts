import { test } from "node:test";
import assert from "node:assert/strict";
import { APOLLO_PEOPLE_SEARCH_PATH, buildPeopleSearchBody, normalizePerson } from "../lib/intelligence/apollo";

test("people search uses the current endpoint, not the retired one", () => {
  assert.equal(APOLLO_PEOPLE_SEARCH_PATH, "/mixed_people/api_search");
});

test("the domain goes in as a list, with titles and seniorities when given", () => {
  assert.deepEqual(buildPeopleSearchBody("nike.com", { titles: ["CMO"], seniorities: ["vp"], perPage: 5 }), {
    q_organization_domains_list: ["nike.com"], page: 1, per_page: 5, person_titles: ["CMO"], person_seniorities: ["vp"],
  });
  assert.deepEqual(buildPeopleSearchBody("example.com", { perPage: 1 }), { q_organization_domains_list: ["example.com"], page: 1, per_page: 1 });
});

test("a limited profile from the new endpoint still gives a usable person", () => {
  const p = normalizePerson({ id: "1", first_name: "Marie", last_name_obfuscated: "Tr***t", title: "Marketing Director", organization: { name: "Nike" } });
  assert.equal(p.name, "Marie Tr***t");
  assert.equal(p.title, "Marketing Director");
  assert.equal(p.email, null);
  assert.equal(p.organization_name, "Nike");
});
