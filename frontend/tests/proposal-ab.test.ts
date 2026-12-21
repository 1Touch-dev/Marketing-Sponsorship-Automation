import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  applyAbDisplay,
  isAbVariant,
  metricsWindowFromConfig,
  parseAbVariant,
  parseProposalAbConfig,
  resolveProposalAb,
  resolveStaffAbPreview,
  suggestProposalAbLeader,
  MIN_UNIQUE_VISITORS_FOR_LEADING,
  type ProposalAbTestConfig,
} from "../lib/proposals/ab-test";

const baseConfig = (): ProposalAbTestConfig => ({
  element: "cta_text",
  variant_a: "Tenho Interesse",
  variant_b: "Quero Saber Mais",
  created_at: "2026-01-01T00:00:00Z",
  status: "running",
  winner: null,
});

test("isAbVariant / parseAbVariant only A or B", () => {
  assert.equal(isAbVariant("A"), true);
  assert.equal(isAbVariant("B"), true);
  assert.equal(isAbVariant("C"), false);
  assert.equal(parseAbVariant("A"), "A");
  assert.equal(parseAbVariant("x"), null);
});

test("resolve: preview applies text and skips tracking", () => {
  const r = resolveProposalAb({
    config: baseConfig(),
    previewV: "B",
    cookieVariant: "A",
  });
  assert.equal(r.mode, "preview");
  assert.equal(r.applyVariant, "B");
  assert.equal(r.trackVariant, null);
  assert.equal(r.preview, true);
});

test("resolve: archived → original, no tracking", () => {
  const r = resolveProposalAb({
    config: { ...baseConfig(), status: "archived" },
    previewV: null,
    cookieVariant: "B",
  });
  assert.equal(r.mode, "archived");
  assert.equal(r.applyVariant, null);
  assert.equal(r.trackVariant, null);
});

test("resolve: winner uses apply path and tracks", () => {
  const r = resolveProposalAb({
    config: { ...baseConfig(), status: "winner_selected", winner: "B" },
    previewV: null,
    cookieVariant: "A",
  });
  assert.equal(r.mode, "winner");
  assert.equal(r.applyVariant, "B");
  assert.equal(r.trackVariant, "B");
});

test("resolve: running uses cookie sticky", () => {
  const r = resolveProposalAb({
    config: baseConfig(),
    previewV: null,
    cookieVariant: "B",
  });
  assert.equal(r.mode, "running");
  assert.equal(r.applyVariant, "B");
  assert.equal(r.trackVariant, "B");
});

test("applyAbDisplay hero and cta", () => {
  const hero = applyAbDisplay({
    config: { ...baseConfig(), element: "hero_text", variant_a: "Hero A", variant_b: "Hero B" },
    applyVariant: "B",
    originalTitle: "Original",
    defaultCta: "CTA",
  });
  assert.equal(hero.heroTitle, "Hero B");
  assert.equal(hero.ctaText, "CTA");

  const cta = applyAbDisplay({
    config: baseConfig(),
    applyVariant: "B",
    originalTitle: "Original",
    defaultCta: "CTA",
  });
  assert.equal(cta.heroTitle, "Original");
  assert.equal(cta.ctaText, "Quero Saber Mais");
});

test("leading requires 20 unique visitors per variant", () => {
  assert.equal(MIN_UNIQUE_VISITORS_FOR_LEADING, 20);
  const low = suggestProposalAbLeader({
    uniqueVisitors: { A: 19, B: 20 },
    interests: { A: 5, B: 1 },
  });
  assert.equal(low.reason, "not_enough_data");
  assert.equal(low.leading, null);

  const ok = suggestProposalAbLeader({
    uniqueVisitors: { A: 20, B: 20 },
    interests: { A: 5, B: 1 },
  });
  assert.equal(ok.reason, "ok");
  assert.equal(ok.leading, "A");

  const tie = suggestProposalAbLeader({
    uniqueVisitors: { A: 20, B: 20 },
    interests: { A: 3, B: 3 },
  });
  assert.equal(tie.reason, "tie");
});

test("parseProposalAbConfig rejects incomplete", () => {
  assert.equal(parseProposalAbConfig(null), null);
  assert.equal(parseProposalAbConfig({ element: "cta_text" }), null);
  const ok = parseProposalAbConfig({
    element: "hero_text",
    variant_a: "a",
    variant_b: "b",
    created_at: "2026-01-01T00:00:00Z",
  });
  assert.ok(ok);
  assert.equal(ok?.status, "running");
});

test("metricsWindowFromConfig freezes at winner_picked_at or archived_at", () => {
  assert.deepEqual(metricsWindowFromConfig(null), { since: null, until: null });
  assert.deepEqual(metricsWindowFromConfig(baseConfig()), {
    since: "2026-01-01T00:00:00Z",
    until: null,
  });
  assert.deepEqual(
    metricsWindowFromConfig({
      ...baseConfig(),
      status: "winner_selected",
      winner: "B",
      winner_picked_at: "2026-02-01T12:00:00Z",
    }),
    { since: "2026-01-01T00:00:00Z", until: "2026-02-01T12:00:00Z" },
  );
  assert.deepEqual(
    metricsWindowFromConfig({
      ...baseConfig(),
      status: "archived",
      archived_at: "2026-03-01T00:00:00Z",
    }),
    { since: "2026-01-01T00:00:00Z", until: "2026-03-01T00:00:00Z" },
  );
});

test("resolveStaffAbPreview previews Variant A/B before approval without altering default internal view", () => {
  const heroCfg = {
    element: "hero_text",
    variant_a: "Headline A",
    variant_b: "Headline B",
    created_at: "2026-01-01T00:00:00Z",
    status: "running",
  };

  // Without ?v= -> base proposal title & default CTA untouched
  const base = resolveStaffAbPreview({
    rawConfig: heroCfg,
    queryV: null,
    originalTitle: "Draft Title",
    defaultCta: "Tenho Interesse",
  });
  assert.equal(base.preview, null);
  assert.equal(base.ctaText, "Tenho Interesse");
  assert.ok(base.config);

  // With ?v=A and ?v=B -> applies hero variant even before approval / even if archived
  const prevA = resolveStaffAbPreview({
    rawConfig: heroCfg,
    queryV: "A",
    originalTitle: "Draft Title",
    defaultCta: "Tenho Interesse",
  });
  assert.equal(prevA.preview?.variant, "A");
  assert.equal(prevA.preview?.heroTitle, "Headline A");

  const prevB = resolveStaffAbPreview({
    rawConfig: { ...heroCfg, status: "archived" },
    queryV: "B",
    originalTitle: "Draft Title",
    defaultCta: "Tenho Interesse",
  });
  assert.equal(prevB.preview?.variant, "B");
  assert.equal(prevB.preview?.heroTitle, "Headline B");

  // CTA variant preview
  const ctaPrevB = resolveStaffAbPreview({
    rawConfig: baseConfig(),
    queryV: "B",
    originalTitle: "Draft Title",
    defaultCta: "Tenho Interesse",
  });
  assert.equal(ctaPrevB.preview?.variant, "B");
  assert.equal(ctaPrevB.ctaText, "Quero Saber Mais");
  assert.equal(ctaPrevB.preview?.heroTitle, "Draft Title");
});

test("internal proposal view and A/B panel wire ?v=A and ?v=B preview without ViewTracker", () => {
  const root = path.resolve(__dirname, "..");
  const internalView = fs.readFileSync(path.join(root, "app/proposals/[id]/view/page.tsx"), "utf8");
  const abPanel = fs.readFileSync(path.join(root, "app/proposals/[id]/ab-test-panel.tsx"), "utf8");
  const publicView = fs.readFileSync(path.join(root, "app/(public)/proposals/view/[token]/page.tsx"), "utf8");

  assert.match(internalView, /resolveStaffAbPreview\(/, "internal view resolves ?v=A/B");
  assert.doesNotMatch(internalView, /ViewTracker/, "internal view never mounts ViewTracker");
  assert.match(abPanel, /\/proposals\/\$\{proposalId\}\/view\?v=A/, "A/B panel links to Variant A internal preview");
  assert.match(abPanel, /\/proposals\/\$\{proposalId\}\/view\?v=B/, "A/B panel links to Variant B internal preview");
  assert.match(
    publicView,
    /\/proposals\/\$\{proposal\.id\}\/view\$\{previewV \? `\?v=\$\{previewV\}` : ""\}/,
    "ProposalNotReady internalHref preserves ?v=A/B for club staff",
  );
});
