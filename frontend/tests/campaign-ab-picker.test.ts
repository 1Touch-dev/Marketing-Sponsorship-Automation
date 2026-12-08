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
  created_at: "2026-03-12T15:00:00Z",
};

const googleB: CampaignPickerOption = {
  id: "2",
  title: "Google × Coritiba FC — sponsorship",
  company_name: "Alphabet Inc",
  created_at: "2026-01-05T12:00:00Z",
};

const noCompany: CampaignPickerOption = {
  id: "3",
  title: "Orphan campaign",
  company_name: null,
  created_at: null,
};

test("campaignOptionLabel includes company and date; duplicates stay distinct", () => {
  const a = campaignOptionLabel(googleA);
  const b = campaignOptionLabel(googleB);
  assert.match(a, /Google × Coritiba FC — sponsorship/);
  assert.match(a, /Google Brasil/);
  assert.match(b, /Alphabet Inc/);
  assert.notEqual(a, b);
  assert.match(a, /\d{2}\/\d{2}\/\d{4}/);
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

test("matchesCampaignQuery: title and company", () => {
  assert.equal(matchesCampaignQuery(googleA, "google"), true);
  assert.equal(matchesCampaignQuery(googleA, "BRASIL"), true);
  assert.equal(matchesCampaignQuery(googleA, "alphabet"), false);
  assert.equal(matchesCampaignQuery(googleB, "alphabet"), true);
  assert.equal(matchesCampaignQuery(noCompany, "orphan"), true);
});
