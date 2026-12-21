import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { NOT_FROZEN_SPONSOR_NOTICE } from "../components/proposals/proposal-not-ready";
import {
  UNFROZEN_SPONSOR_NOTICE,
  checkEmailPublicProposalLinks,
  extractPublicProposalTokens,
  frozenGateFailure,
  isPublicShareReady,
  needsBaselineFreeze,
  publicProposalLink,
  stripPublicProposalLinks,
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

test("publicProposalLink emits /proposals/view/<token> only when frozen and share_token exists, never staff URLs", () => {
  const appUrl = "https://sponsorship.coritiba.com.br/";
  // Frozen + share_token -> public link
  assert.equal(
    publicProposalLink({ status: "approved", approved_revision_id: "rev-1", share_token: "tok_abc" }, frozenRev, appUrl),
    "https://sponsorship.coritiba.com.br/proposals/view/tok_abc",
  );
  // Approved WITHOUT frozen wording (even with share_token!) -> empty string
  assert.equal(
    publicProposalLink({ status: "approved", approved_revision_id: null, share_token: "tok_abc" }, undefined, appUrl),
    "",
  );
  // Draft with share_token -> empty string
  assert.equal(
    publicProposalLink({ status: "draft", approved_revision_id: null, share_token: "tok_abc" }, undefined, appUrl),
    "",
  );
  // Frozen WITHOUT share_token -> empty string (never /proposals/<id>)
  assert.equal(
    publicProposalLink({ status: "approved", approved_revision_id: "rev-1", share_token: null }, frozenRev, appUrl),
    "",
  );
});

test("frozenGateFailure distinguishes baseline-freeze needed from unapproved or broken revisions", () => {
  assert.equal(
    frozenGateFailure({ status: "approved", approved_revision_id: "rev-1" }, frozenRev, "exporting the branded PDF"),
    null,
  );
  const unfrozen = frozenGateFailure(
    { status: "approved", approved_revision_id: null },
    undefined,
    "exporting the branded PDF",
  );
  assert.ok(unfrozen);
  assert.equal(unfrozen.code, "wording_not_frozen");
  assert.match(unfrozen.error, /Freeze the approved wording before exporting the branded PDF/);

  const draft = frozenGateFailure(
    { status: "draft", approved_revision_id: null },
    undefined,
    "sending the contract for signature",
  );
  assert.ok(draft);
  assert.equal(draft.code, "proposal_not_ready");
  assert.match(draft.error, /Approve the proposal \(with frozen wording\) before sending the contract for signature/);

  const broken = frozenGateFailure(
    { status: "approved", approved_revision_id: "missing-rev" },
    undefined,
    "sending the contract for signature",
  );
  assert.ok(broken);
  assert.equal(broken.code, "proposal_not_ready");
  assert.match(broken.error, /approved revision.*could not be loaded/i);
});

test("extractPublicProposalTokens and stripPublicProposalLinks catch raw and click-wrapped /proposals/view/ links", () => {
  const html = `
    <p>Veja: <a href="https://app.example.test/api/emails/e1/click?url=https%3A%2F%2Fapp.example.test%2Fproposals%2Fview%2Ftok_wrapped_1">Ver Proposta</a></p>
    <p>Ou acesse: https://app.example.test/proposals/view/tok_raw_2</p>
  `;
  assert.deepEqual(extractPublicProposalTokens(html), ["tok_raw_2", "tok_wrapped_1"]);
  assert.deepEqual(extractPublicProposalTokens("Hello sponsor, let's schedule a call."), []);

  const stripped = stripPublicProposalLinks(
    "Olá!\n\nVer Proposta Completa → <https://app.example.test/api/emails/e1/click?url=https%3A%2F%2Fapp.example.test%2Fproposals%2Fview%2Ftok_1>\n\nOu acesse: https://app.example.test/proposals/view/tok_1",
  );
  assert.equal(extractPublicProposalTokens(stripped).length, 0);
  assert.match(stripped, /Olá!/);
});

test("checkEmailPublicProposalLinks blocks unfrozen proposal links and allows frozen ones (zero queries when no link)", async () => {
  let queried = 0;
  const untouchedSb = {
    from() {
      queried += 1;
      throw new Error("should not query when no /proposals/view/ link is present");
    },
  };
  const noLink = await checkEmailPublicProposalLinks(untouchedSb, "t1", {
    subject: "Parceria",
    body_text: "Podemos agendar uma conversa?",
    body_html: "<p>Podemos agendar uma conversa?</p>",
  });
  assert.deepEqual(noLink, { ok: true });
  assert.equal(queried, 0);

  function fakeProposalSb(proposals: Array<Record<string, unknown>>, revisions: Array<Record<string, unknown>>) {
    return {
      from(table: string) {
        const result = {
          data: table === "proposals" ? proposals : revisions,
          error: null,
        };
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: () => chain,
          in: () => chain,
          then: (resolve: (v: typeof result) => unknown) => Promise.resolve(result).then(resolve),
        };
        return chain;
      },
    };
  }

  // Unfrozen approved proposal -> 409 blocked
  const blocked = await checkEmailPublicProposalLinks(
    fakeProposalSb(
      [{ id: "prop-1", status: "approved", approved_revision_id: null, share_token: "tok_unfrozen" }],
      [],
    ),
    "t1",
    {
      body_html: `<a href="https://app.example.test/api/emails/1/click?url=https%3A%2F%2Fapp.example.test%2Fproposals%2Fview%2Ftok_unfrozen">Ver</a>`,
    },
  );
  assert.equal(blocked.ok, false);
  if (!blocked.ok) {
    assert.equal(blocked.status, 409);
    assert.equal(blocked.code, "proposal_link_not_frozen");
  }

  // Frozen approved proposal -> allowed
  const allowed = await checkEmailPublicProposalLinks(
    fakeProposalSb(
      [{ id: "prop-1", status: "approved", approved_revision_id: "rev-1", share_token: "tok_frozen" }],
      [{ id: "rev-1", proposal_id: "prop-1", revision_number: 1, title: "Approved", content: {}, created_at: null }],
    ),
    "t1",
    {
      body_text: "Confira: https://app.example.test/proposals/view/tok_frozen",
    },
  );
  assert.deepEqual(allowed, { ok: true });
});

test("export-pdf, send-for-signature, share, and email routes all enforce frozen wording gates", () => {
  const root = path.resolve(__dirname, "..");
  const exportPdf = fs.readFileSync(path.join(root, "app/api/proposals/[id]/export-pdf/route.ts"), "utf8");
  const sendSig = fs.readFileSync(path.join(root, "app/api/contracts/[id]/send-for-signature/route.ts"), "utf8");
  const shareRoute = fs.readFileSync(path.join(root, "app/api/proposals/[id]/share/route.ts"), "utf8");
  const emailGen = fs.readFileSync(path.join(root, "app/api/emails/generate/route.ts"), "utf8");
  const agentTools = fs.readFileSync(path.join(root, "lib/agents/tools.ts"), "utf8");
  const sendApproved = fs.readFileSync(path.join(root, "lib/mail/send-approved.ts"), "utf8");
  const sendRoute = fs.readFileSync(path.join(root, "app/api/emails/[id]/send/route.ts"), "utf8");

  for (const [name, src] of [
    ["export-pdf", exportPdf],
    ["send-for-signature", sendSig],
    ["share", shareRoute],
  ] as const) {
    assert.match(src, /frozenGateFailure\(/, `${name} checks frozenGateFailure before acting`);
    assert.match(src, /loadFrozenRevisions\(/, `${name} loads frozen revisions`);
  }

  for (const [name, src] of [
    ["emails/generate", emailGen],
    ["agents/tools", agentTools],
  ] as const) {
    assert.match(src, /publicProposalLink\(/, `${name} computes link via publicProposalLink`);
    assert.doesNotMatch(src, /\/proposals\/\$\{proposal\.id\}/, `${name} never leaks staff /proposals/<id> link`);
  }

  for (const [name, src] of [
    ["mail/send-approved", sendApproved],
    ["emails/[id]/send", sendRoute],
    ["agents/tools", agentTools],
  ] as const) {
    assert.match(src, /checkEmailPublicProposalLinks\(/, `${name} blocks sending unfrozen /proposals/view/ links`);
  }
});
