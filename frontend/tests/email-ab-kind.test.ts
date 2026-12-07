import test from "node:test";
import assert from "node:assert/strict";
import {
  campaignLabel,
  normalizeAbKind,
  validateCampaignKindIds,
} from "../lib/email-ab/kind";

const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b2";

test("normalizeAbKind defaults to email", () => {
  assert.equal(normalizeAbKind(undefined), "email");
  assert.equal(normalizeAbKind("campaign"), "campaign");
  assert.equal(normalizeAbKind("email"), "email");
});

test("validateCampaignKindIds allows email kind without campaigns", () => {
  assert.equal(validateCampaignKindIds("email", null, null), null);
});

test("validateCampaignKindIds requires both ids for campaign", () => {
  assert.match(validateCampaignKindIds("campaign", A, null) ?? "", /requires/);
  assert.match(validateCampaignKindIds("campaign", null, B) ?? "", /requires/);
});

test("validateCampaignKindIds rejects same campaign A and B", () => {
  assert.match(validateCampaignKindIds("campaign", A, A) ?? "", /different/);
});

test("validateCampaignKindIds accepts distinct campaign uuids", () => {
  assert.equal(validateCampaignKindIds("campaign", A, B), null);
});

test("campaignLabel shows campaign removed when missing", () => {
  assert.equal(campaignLabel(null, null), "campaign removed");
  assert.equal(campaignLabel(A, null), "campaign removed");
  assert.equal(campaignLabel(A, "  Jersey  "), "Jersey");
});
