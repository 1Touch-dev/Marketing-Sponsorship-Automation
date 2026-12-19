import assert from "node:assert/strict";
import test from "node:test";
import { NOT_FROZEN_SPONSOR_NOTICE } from "../components/proposals/proposal-not-ready";
import {
  UNFROZEN_SPONSOR_NOTICE,
  isPublicShareReady,
  needsBaselineFreeze,
  type FrozenRevision,
} from "../lib/proposals/frozen";

const frozenRev: FrozenRevision = {
  id: "rev-1",
  proposal_id: "prop-1",
  revision_number: 1,
  title: "Approved Title",
  content: { executive_summary: "Approved summary" },
  created_at: "2026-12-18T10:00:00Z",
};

test("unfrozen sponsor notice matches not-ready not_frozen copy", () => {
  assert.equal(UNFROZEN_SPONSOR_NOTICE, NOT_FROZEN_SPONSOR_NOTICE);
  assert.match(NOT_FROZEN_SPONSOR_NOTICE, /not been frozen/i);
  assert.match(NOT_FROZEN_SPONSOR_NOTICE, /not ready to share/i);
});

test("public share readiness requires both sponsor-visible status and a valid frozen revision", () => {
  // Draft or first-time under_review: never share-ready, does not offer baseline freeze
  assert.equal(isPublicShareReady({ status: "draft", approved_revision_id: null }, undefined), false);
  assert.equal(needsBaselineFreeze({ status: "draft", approved_revision_id: null }, undefined), false);
  assert.equal(isPublicShareReady({ status: "under_review", approved_revision_id: null }, undefined), false);
  assert.equal(needsBaselineFreeze({ status: "under_review", approved_revision_id: null }, undefined), false);

  // Approved/sent/active_contract WITHOUT frozen wording: NOT share-ready (hides WhatsApp & copy), offers freeze
  for (const status of ["approved", "sent", "active_contract"]) {
    assert.equal(isPublicShareReady({ status, approved_revision_id: null }, undefined), false);
    assert.equal(needsBaselineFreeze({ status, approved_revision_id: null }, undefined), true);
  }

  // Approved WITH valid frozen revision: share-ready, no freeze needed
  assert.equal(isPublicShareReady({ status: "approved", approved_revision_id: "rev-1" }, frozenRev), true);
  assert.equal(needsBaselineFreeze({ status: "approved", approved_revision_id: "rev-1" }, frozenRev), false);

  // Re-review after edit WITH prior frozen revision: still share-ready on frozen wording
  assert.equal(isPublicShareReady({ status: "under_review", approved_revision_id: "rev-1" }, frozenRev), true);
  assert.equal(needsBaselineFreeze({ status: "under_review", approved_revision_id: "rev-1" }, frozenRev), false);

  // Broken revision pointer (approved_revision_id set, but revision missing/mismatched): NOT share-ready, NOT baseline freeze
  assert.equal(isPublicShareReady({ status: "approved", approved_revision_id: "missing-rev" }, undefined), false);
  assert.equal(needsBaselineFreeze({ status: "approved", approved_revision_id: "missing-rev" }, undefined), false);
});
