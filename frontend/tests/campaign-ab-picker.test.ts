import test from "node:test";
import assert from "node:assert/strict";
import {
  campaignOptionLabel,
  matchesCampaignQuery,
  type CampaignPickerOption,
} from "../lib/campaigns/ab-picker";

const googleA: CampaignPickerOption = {
  id: "1",
  title: "Google × Coritiba FC — sponsorship",
  company_name: "Google Brasil",
  created_at: "2026-10-05T15:00:00Z",
  status: "draft",
};

const googleB: CampaignPickerOption = {
  id: "2",
  title: "Google × Coritiba FC — sponsorship",
  company_name: "Google Brasil",
  created_at: "2026-10-05T18:30:00Z",
  status: "active",
};

const noCompany: CampaignPickerOption = {
  id: "3",
  title: "Orphan campaign",
  company_name: null,
  created_at: null,
  status: null,
};

test("campaignOptionLabel includes time and status so same-day duplicates differ", () => {
  const a = campaignOptionLabel(googleA);
  const b = campaignOptionLabel(googleB);
  assert.match(a, /Google × Coritiba FC — sponsorship/);
  assert.match(a, /Google Brasil/);
  assert.match(a, /draft/);
  assert.match(b, /active/);
  assert.notEqual(a, b);
  assert.match(a, /\d{2}\/\d{2}\/\d{4}/);
  assert.match(a, /\d{2}:\d{2}/);
});

test("campaignOptionLabel uses No company and — when missing", () => {
  const label = campaignOptionLabel(noCompany);
  assert.match(label, /Orphan campaign/);
  assert.match(label, /No company/);
  assert.match(label, /—/);
});

test("matchesCampaignQuery: empty query matches all", () => {
  assert.equal(matchesCampaignQuery(googleA, ""), true);
  assert.equal(matchesCampaignQuery(googleA, "   "), true);
});

test("matchesCampaignQuery: title, company, and status", () => {
  assert.equal(matchesCampaignQuery(googleA, "google"), true);
  assert.equal(matchesCampaignQuery(googleA, "BRASIL"), true);
  assert.equal(matchesCampaignQuery(googleA, "draft"), true);
  assert.equal(matchesCampaignQuery(googleA, "active"), false);
  assert.equal(matchesCampaignQuery(googleB, "active"), true);
  assert.equal(matchesCampaignQuery(noCompany, "orphan"), true);
});
