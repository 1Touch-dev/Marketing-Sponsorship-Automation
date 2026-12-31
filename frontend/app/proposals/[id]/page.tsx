import { ScrollToHash } from "@/components/shared/scroll-to-hash";
import { RoleGate } from "@/components/auth/role-gate";
import { supabaseAdmin } from "@/lib/supabase/server";
import { resolveTenantId, getTenantById } from "@/lib/tenants/current";
import { loadSponsorClaims } from "@/lib/claims/sponsor-claims";
import { resolveAppUrl } from "@/lib/url";
import { CORITIBA_TENANT_ID } from "@/lib/tenants/types";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Edit3, ArrowLeft } from "lucide-react";
import Link from "next/link";
import { ApprovalPanel } from "./approval-panel";
import { ApprovalFlowPanel } from "./approval-flow-panel";
import { GenerateEmailPanel } from "./generate-email-panel";
import { DuplicateProposalButton } from "./duplicate-proposal-button";
import { ProposalLandingPage } from "@/components/proposals/proposal-landing-page";
import { ProposalShareButton } from "./proposal-share-button";
import { AccessGateSettings } from "./access-gate-settings";
import { DocumentBundleManager } from "./document-bundle-manager";
import { FulfillmentTasksPanel } from "./fulfillment-tasks-panel";
import { ESignaturePanel } from "./esignature-panel";
import { EnhanceProposalButton } from "./enhance-proposal-button";
import { ExecutionBriefPanel } from "@/components/proposals/execution-brief-panel";
import { ProposalBrandGraphicsWrapper } from "@/components/proposals/proposal-brand-graphics-wrapper";
import { fetchProposalImagesForLanding } from "@/lib/proposals/fetch-proposal-images";
import { getProposalAbMetrics, getProposalEngagementStats, getProposalInterests, getProposalVisitorBreakdown } from "@/lib/proposals/engagement";
import { metricsWindowFromConfig, parseProposalAbConfig } from "@/lib/proposals/ab-test";
import { ApprovalRoleGate, SalesRoleGate } from "./role-gates";
import { SaveVersionButton } from "@/components/proposals/save-version-button";
import { VersionHistoryPanel } from "@/components/proposals/version-history-panel";
import { ConvertToContractButton } from "@/components/proposals/convert-to-contract-button";
import { checkProposalDrift } from "@/lib/proposals/revision-store";
import { APPROVAL_EXPIRED_REASON } from "@/lib/proposals/approval-guard";
import { COMMERCIAL_CONTENT_KEYS } from "@/lib/proposals/revisions";
import { isPublicShareReady, loadFrozenRevisions, needsBaselineFreeze } from "@/lib/proposals/frozen";
import { loadProof } from "@/lib/contracts/evidence-store";
import { ProposalPackages } from "@/components/proposals/proposal-packages";
import { ABTestPanel } from "./ab-test-panel";
import { FreezeWordingButton } from "./freeze-wording-button";
import type { ProposalContent } from "@/types/database";
import type { StrategyVariant, PricingTier, VisualPrompt, CompanyIntelligence, ExecutionBrief } from "@/lib/ai/schemas";

export const dynamic = "force-dynamic";

export default async function ProposalDetailPage({ params }: { params: { id: string } }) {
  const sb = supabaseAdmin();
  const tenantId = await resolveTenantId();
  const tenantRow = await getTenantById(tenantId);
  const isCoritiba = tenantId === CORITIBA_TENANT_ID;
  const tenantDisplay = {
    isCoritiba,
    clubName: tenantRow?.club_facts.short_name ?? tenantRow?.club_facts.club_name ?? "o clube",
    clubFullName: tenantRow?.club_facts.club_name ?? "o clube",
    // Coritiba's known-good asset path — not trusting the DB's crest_url for
    // this tenant since migration 0047 seeded a mismatched extension (.svg,
    // no such file); other tenants use whatever they've actually configured.
    crestUrl: isCoritiba ? "/brand/coritiba-crest.png" : (tenantRow?.branding.crest_url ?? null),
    stadiumName: tenantRow?.club_facts.stadium_name,
    city: tenantRow?.club_facts.city,
    state: tenantRow?.club_facts.state,
    claims: (await loadSponsorClaims(sb, tenantId)).claims,
  };
  const { data: proposal } = await sb
    .from("proposals")
    .select("*, companies(*), campaigns(title, summary)")
    .eq("id", params.id)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (!proposal) notFound();

  const { data: versions } = await sb
    .from("proposal_versions")
    .select("id, version, edit_reason, edited_by, created_at, content, content_md")
    .eq("proposal_id", proposal.id)
    .eq("tenant_id", tenantId)
    .order("version", { ascending: false });

  const { data: approvals } = await sb
    .from("approvals")
    .select("decision, comments, created_at")
    .eq("proposal_id", proposal.id)
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false });

  const inlineImages = await fetchProposalImagesForLanding(proposal.id);
  const hasImages = inlineImages.length > 0;

  const engagement = await getProposalEngagementStats(sb, proposal.id);
  const visitorBreakdown = await getProposalVisitorBreakdown(sb, proposal.id);
  const interests = await getProposalInterests(sb, tenantId, proposal.id);
  const abConfigParsed = parseProposalAbConfig(
    (proposal as { ab_test_config?: unknown }).ab_test_config,
  );
  const abWindow = metricsWindowFromConfig(abConfigParsed);
  const abMetrics = await getProposalAbMetrics(sb, proposal.id, abWindow);
  const viewCount = engagement.view_count;

  // Task 11 — e-signature panel only renders once a contract exists on
  // this proposal (same gating as the Fulfillment Checklist above it).
  const { data: linkedContract } = await sb
    .from("contracts")
    .select("id, signature_status, signing_url, signed_pdf_url")
    .eq("proposal_id", proposal.id)
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  type EnrichedProposal = typeof proposal & {
    companies: { company_name: string; industry?: string | null; website?: string | null; country?: string | null; notes?: string | null; logo_url?: string | null } | null;
    campaigns: { title: string; summary?: string | null } | null;
    status_reason?: string | null;
    prompt_version?: string | null;
    strategy_variants?: StrategyVariant[] | null;
    pricing_tiers?: PricingTier[] | null;
    visual_prompts?: VisualPrompt[] | null;
    intelligence?: CompanyIntelligence | null;
    share_token?: string | null;
    ab_test_config?: Record<string, unknown> | null;
  };

  const p = proposal as EnrichedProposal;

  // Determine if sponsor logo is available (from company or uploaded assets)
  const uploadedAssets = ((proposal.content as unknown as { uploaded_assets?: Array<{ url: string }> })?.uploaded_assets) ?? [];
  const hasLogo = !!(
    p.companies?.logo_url ||
    uploadedAssets.length > 0
  );
  const company = p.companies;
  const campaign = p.campaigns;
  const canSendOutreach = proposal.status === "approved";
  const approvedRevisionId = (proposal as { approved_revision_id?: string | null }).approved_revision_id ?? null;
  const frozenRevisions = await loadFrozenRevisions(sb, tenantId, [
    { id: proposal.id, approved_revision_id: approvedRevisionId },
  ]);
  const frozenRevision = frozenRevisions.get(proposal.id);
  const sponsorReady = isPublicShareReady(
    { status: proposal.status, approved_revision_id: approvedRevisionId },
    frozenRevision,
  );
  const needsFreeze = needsBaselineFreeze(
    { status: proposal.status, approved_revision_id: approvedRevisionId },
    frozenRevision,
  );
  const approvedRevision: { revision_number: number; title: string | null; content: Record<string, unknown> } | null =
    frozenRevision
      ? {
          revision_number: frozenRevision.revision_number,
          title: frozenRevision.title,
          content: frozenRevision.content,
        }
      : null;
  const drift = await checkProposalDrift(sb, tenantId, proposal.id);
  const approvalExpired = (drift.ok && drift.drift.drifted) || p.status_reason === APPROVAL_EXPIRED_REASON;
  const revisionBadgeLabel =
    approvedRevision && (proposal.status === "approved" || proposal.status === "sent")
      ? `${proposal.status === "sent" ? "Sent" : "Approved"}, version ${approvedRevision.revision_number}`
      : undefined;
  const proof = linkedContract?.id ? await loadProof(sb, tenantId, linkedContract.id) : null;
  const signatureLabel = proof?.proof.label ?? null;

  const hasIntelligenceLayer = !!(
    p.strategy_variants?.length ||
    p.pricing_tiers?.length ||
    p.visual_prompts?.length ||
    p.intelligence
  );

  return (
    <>
      <PageHeader
        layout="stacked"
        title={proposal.title}
        titleClassName="text-xl font-semibold tracking-tight line-clamp-2"
        description={`${company?.company_name ?? "—"} · v${proposal.version} · last updated ${formatDate(proposal.updated_at)} · ${viewCount ?? 0} sponsor views`}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Button asChild variant="ghost" size="sm" className="gap-1.5">
              <Link href="/proposals">
                <ArrowLeft className="h-3.5 w-3.5" /> All
              </Link>
            </Button>
            <RoleGate permission="edit_proposal">
              <DuplicateProposalButton proposalId={proposal.id} />
              <SaveVersionButton proposalId={proposal.id} />
            </RoleGate>
            <Button asChild variant="outline" size="sm">
              <Link href={`/proposals/${proposal.id}/view`} target="_blank">
                Landing Page ↗
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href={`/proposals/${proposal.id}/deck`} target="_blank">
                📄 Ver Deck PDF
              </Link>
            </Button>
            {sponsorReady && p.share_token && (
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`Proposta de Patrocínio Coritiba FC — ${p.title}\n\n${resolveAppUrl()}/proposals/view/${p.share_token}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-accent transition-colors text-green-700 border-green-300 hover:bg-green-50"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
                WhatsApp
              </a>
            )}
            <EnhanceProposalButton proposalId={proposal.id} hasIntelligence={hasIntelligenceLayer} />
            <RoleGate permission="edit_proposal">
            <ProposalShareButton
              proposalId={proposal.id}
              shareToken={p.share_token ?? null}
              sponsorReady={sponsorReady}
              needsFreeze={needsFreeze}
            />
            </RoleGate>
            {sponsorReady ? (
              <Button asChild variant="outline" size="sm">
                <a href={`/api/proposals/${proposal.id}/export-pdf`}>
                  📑 Export Branded PDF
                </a>
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled
                title={
                  needsFreeze
                    ? "Freeze the approved wording before exporting the branded PDF."
                    : "Approve the proposal (with frozen wording) before exporting the branded PDF."
                }
              >
                📑 Export Branded PDF
              </Button>
            )}
            {proposal.status === "approved" && (
              <RoleGate permission="edit_proposal"><ConvertToContractButton
                proposalId={proposal.id}
                proposalTitle={proposal.title}
                companyId={p.companies?.id ?? null}
              /></RoleGate>
            )}
            <RoleGate permission="edit_proposal">
            <Button asChild size="sm" className="gap-1.5">
              <Link href={`/proposals/${proposal.id}/edit`}>
                <Edit3 className="h-3.5 w-3.5" /> Edit
              </Link>
            </Button>
            </RoleGate>
            <StatusBadge status={proposal.status} label={revisionBadgeLabel} />
          </div>
        }
      />

      {/* Guided approval flow — where this proposal stands and what's next.
          Found in the 2026-09-23 UX audit: this was the single most useful
          "what's the status" element on the page, but sat ~65% of the way
          down a 10,450px page, below a giant title and a full proposal-text
          block. Moved directly under the header, above the fold. */}
      <div className="mb-6">
        <ApprovalFlowPanel
          proposalId={proposal.id}
          proposalStatus={proposal.status}
          shareToken={p.share_token ?? null}
          sponsorReady={sponsorReady}
          needsFreeze={needsFreeze}
          hasImages={hasImages}
          hasLogo={hasLogo}
        />
      </div>

      {needsFreeze && (
        <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-800 px-4 py-3 flex items-center justify-between gap-4 flex-wrap">
          <div>
            <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
              Approved wording has not been frozen yet
            </p>
            <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
              Sponsors see a not-ready page until the approved wording is frozen. Freeze the current wording to unlock WhatsApp and public link sharing.
            </p>
          </div>
          <FreezeWordingButton
            proposalId={proposal.id}
            fallbackText="Ask an approver to freeze the approved wording."
          />
        </div>
      )}

      {/* Logo upload warning — shown when no logo is present */}
      {!hasLogo && (
        <div className="mb-4 rounded-md border border-yellow-200 bg-yellow-50 dark:bg-yellow-950/20 dark:border-yellow-800 px-4 py-3 flex items-start justify-between gap-4 flex-wrap">
          <div>
            <p className="text-sm font-semibold text-yellow-800 dark:text-yellow-300">
              ⚠️ No sponsor logo uploaded
            </p>
            <p className="text-xs text-yellow-700 dark:text-yellow-400 mt-0.5">
              The landing page will show the company name as text, and image generation is locked. Upload the sponsor&apos;s logo in the Brand Assets section to unlock all features.
            </p>
          </div>
          <Button asChild size="sm" variant="outline" className="shrink-0 border-yellow-300 text-yellow-800 hover:bg-yellow-100">
            <Link href={`/proposals/${proposal.id}#brand-assets`}>
              Upload Logo ↓
            </Link>
          </Button>
        </div>
      )}

      {/* Status banners for actionable states */}
      {proposal.status === "revision_requested" && (
        <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-800 px-4 py-3 flex items-center justify-between gap-4">
          <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
            ✏️ Revision requested — please edit the proposal and re-submit for review.
          </p>
          <Button asChild size="sm" className="gap-1.5 shrink-0">
            <Link href={`/proposals/${proposal.id}/edit`}>
              <Edit3 className="h-3.5 w-3.5" /> Edit now
            </Link>
          </Button>
        </div>
      )}

      {proposal.status === "rejected" && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 dark:bg-red-950/20 dark:border-red-800 px-4 py-3 flex items-center justify-between gap-4">
          <p className="text-sm font-medium text-red-700 dark:text-red-300">
            ❌ This proposal was rejected. You can still edit it and re-submit.
          </p>
          <Button asChild size="sm" variant="outline" className="gap-1.5 shrink-0">
            <Link href={`/proposals/${proposal.id}/edit`}>
              <Edit3 className="h-3.5 w-3.5" /> Edit &amp; Re-submit
            </Link>
          </Button>
        </div>
      )}

      {approvalExpired && (
        <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-800 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
          <p>
            This approval no longer applies.
            {approvedRevision ? ` Version ${approvedRevision.revision_number} was approved.` : ""}
            {" "}The text on this page is back in review.
          </p>
          {approvedRevision && (
            <details className="mt-3">
              <summary className="cursor-pointer font-medium">Open the approved wording</summary>
              <div className="mt-3 space-y-3">
                {approvedRevision.title && (
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-amber-800/80">Title</p>
                    <p className="mt-1 whitespace-pre-wrap">{approvedRevision.title}</p>
                  </div>
                )}
                {COMMERCIAL_CONTENT_KEYS.map((key) => {
                  const text = commercialFieldText(approvedRevision?.content?.[key]);
                  if (!text || (key === "title" && text === approvedRevision?.title)) return null;
                  return (
                    <div key={key}>
                      <p className="text-xs font-medium uppercase tracking-wide text-amber-800/80">{COMMERCIAL_FIELD_LABELS[key]}</p>
                      <p className="mt-1 whitespace-pre-wrap">{text}</p>
                    </div>
                  );
                })}
              </div>
            </details>
          )}
        </div>
      )}

      {p.status_reason && p.status_reason !== APPROVAL_EXPIRED_REASON && proposal.status !== "revision_requested" && proposal.status !== "rejected" && (
        <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
          Status reason: {p.status_reason}
        </div>
      )}

      {/* Completeness check */}
      {(() => {
        const c = (p.content ?? {}) as Record<string, unknown>;
        const missing = ["executive_summary", "campaign_rationale", "activation_plan", "deliverables", "investment_note"]
          .filter(k => !c[k] || (Array.isArray(c[k]) && (c[k] as unknown[]).length === 0) || (typeof c[k] === "string" && (c[k] as string).length < 20));
        return missing.length > 0 ? (
          <div className="mb-4 rounded-md border border-orange-200 bg-orange-50 px-4 py-3 flex items-center justify-between gap-4 flex-wrap">
            <p className="text-sm text-orange-700">
              ⚠️ Proposta incompleta — seções faltando: <strong>{missing.join(", ")}</strong>.
            </p>
            <div className="flex gap-2">
              <EnhanceProposalButton proposalId={proposal.id} hasIntelligence={!!p.intelligence} />
              <Button asChild size="sm" variant="outline">
                <Link href={`/proposals/${proposal.id}/edit`}>Editar manualmente</Link>
              </Button>
            </div>
          </div>
        ) : null;
      })()}

      {/* Premium Landing Page Presentation */}
      {hasIntelligenceLayer ? (
        <div className="mb-8">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold">Apresentação Premium</h2>
              <p className="text-sm text-muted-foreground">Landing page completa com estratégias, preços e visuais</p>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href={`/proposals/${proposal.id}/view`} target="_blank">
                Abrir em tela cheia ↗
              </Link>
            </Button>
          </div>
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <ProposalLandingPage
              proposal={{
                id: p.id,
                title: p.title,
                status: p.status,
                version: p.version,
                created_at: p.created_at,
                content: p.content as ProposalContent,
                strategy_variants: p.strategy_variants,
                pricing_tiers: p.pricing_tiers,
                visual_prompts: p.visual_prompts,
                intelligence: p.intelligence,
                share_token: p.share_token,
              }}
              company={{
                company_name: company?.company_name ?? "",
                industry: company?.industry,
                website: company?.website,
                country: company?.country,
              }}
              campaign={campaign}
              adminMode={true}
              tenant={tenantDisplay}
            />
          </div>
        </div>
      ) : (
        /* Classic view for proposals without intelligence layer */
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
          <div className="lg:col-span-2 space-y-6">
            <Card>
              <CardHeader><CardTitle>Proposal Content</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                {renderSection("Executive summary", (p.content as unknown as Record<string, string>)?.executive_summary)}
                {renderSection("Campaign rationale", (p.content as unknown as Record<string, string>)?.campaign_rationale)}
                {renderSection("Sponsorship value", (p.content as unknown as Record<string, string>)?.sponsorship_value)}
                {renderSection("Activation plan", (p.content as unknown as Record<string, string>)?.activation_plan)}
                {((p.content as unknown as { deliverables?: string[] })?.deliverables ?? []).length > 0 && (
                  <div>
                    <div className="font-medium text-sm">Deliverables</div>
                    <ul className="text-sm text-muted-foreground list-disc ml-5 mt-1">
                      {((p.content as unknown as { deliverables: string[] }).deliverables).map((d: string, i: number) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {renderSection("Investment", (p.content as unknown as Record<string, string>)?.investment_note)}
                {renderBarterTerms((p.content as unknown as { barter_terms?: BarterTerms })?.barter_terms)}
                {renderSection("Call to action", (p.content as unknown as Record<string, string>)?.cta)}
                <div className="text-xs text-muted-foreground border-t pt-2">
                  Generated {formatDate(p.created_at)}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* Brand Assets + Graphics Panel — full width, shown before the 3-col grid
          so it is always at the top on both mobile and desktop */}
      <ProposalBrandGraphicsWrapper
        proposalId={proposal.id}
        companyId={p.companies?.id}
        companyName={p.companies?.company_name ?? ""}
        initialLogoUrl={p.companies?.logo_url}
        campaignTitle={p.campaigns?.title}
        strategyVariants={(p.strategy_variants ?? null) as StrategyVariant[] | null}
        existingAssets={((p.content as unknown as { uploaded_assets?: Array<{ url: string; name: string; path: string }> })?.uploaded_assets) ?? []}
      />

      {/* Admin sidebar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="space-y-6">
          {/* Sponsor interest-form submissions. Independent of the view count: a lead can arrive
              even when no view was tracked. */}
          {interests.length > 0 && (
            <div id="interest" className="scroll-mt-20">
              <ScrollToHash />
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base">
                    Interest requests
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">{interests.length}</span>
                  </CardTitle>
                  <CardDescription>Direct submissions from the public proposal form</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  {interests.map((i) => {
                    const telHref = i.contact_phone ? `tel:${i.contact_phone.replace(/[^\d+]/g, "")}` : null;
                    return (
                      <div key={i.id} className="rounded-md border bg-muted/30 p-3 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-medium break-words">{i.contact_name || "Unnamed"}</div>
                            {i.company && <div className="text-xs text-muted-foreground break-words">{i.company}</div>}
                          </div>
                          <div className="shrink-0 text-right">
                            {i.variant && (
                              <span className="mb-1 inline-block rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold">Variant {i.variant}</span>
                            )}
                            <div className="text-[11px] text-muted-foreground">{formatDate(i.created_at)}</div>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                          {i.contact_email && (
                            <a href={`mailto:${i.contact_email}`} className="text-primary hover:underline break-all">{i.contact_email}</a>
                          )}
                          {i.contact_phone && telHref && (
                            <a href={telHref} className="text-primary hover:underline">{i.contact_phone}</a>
                          )}
                        </div>
                        {i.message && (
                          <div className="rounded border bg-background px-2 py-1.5 text-xs whitespace-pre-wrap break-words">{i.message}</div>
                        )}
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            </div>
          )}

          {/* Phase 5 — engagement analytics (views, time-on-page, scroll depth) */}
          {engagement.view_count > 0 && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Engagement</CardTitle>
                <CardDescription>Sponsor-side share-link activity</CardDescription>
              </CardHeader>
              <CardContent className="space-y-1.5 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">Views</span><span className="font-medium">{engagement.view_count}</span></div>
                {engagement.avg_time_on_page_seconds !== null && (
                  <div className="flex justify-between"><span className="text-muted-foreground">Avg. time on page</span><span className="font-medium">{Math.round(engagement.avg_time_on_page_seconds / 60 * 10) / 10} min</span></div>
                )}
                {engagement.avg_max_scroll_pct !== null && (
                  <div className="flex justify-between"><span className="text-muted-foreground">Avg. scroll depth</span><span className="font-medium">{engagement.avg_max_scroll_pct}%</span></div>
                )}
                {engagement.days_since_last_view !== null && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Last viewed</span>
                    <span className="font-medium">{engagement.days_since_last_view === 0 ? "Today" : `${engagement.days_since_last_view}d ago`}</span>
                  </div>
                )}
                {engagement.days_since_last_view !== null && engagement.days_since_last_view >= 10 && ["sent", "approved"].includes(proposal.status) && (
                  <div className="mt-2 rounded border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-800">
                    ⚠ Gone cold — no view in {engagement.days_since_last_view} days. Consider a follow-up.
                  </div>
                )}

                {/* Per-visitor breakdown — replaces the aggregate-only view
                    count with who actually viewed, once identified via the
                    lead-interest form on the share page. */}
                {visitorBreakdown.length > 0 && (
                  <div className="mt-3 pt-3 border-t space-y-2">
                    <div className="text-xs font-medium text-muted-foreground">By visitor</div>
                    {visitorBreakdown.map((v, i) => (
                      <div key={v.visitor_key ?? `unidentified-${i}`} className="flex items-center justify-between gap-2 rounded-md bg-muted/40 px-2 py-1.5">
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">
                            {v.name || v.email || "Visitante anônimo"}
                          </div>
                          {(v.company || v.email) && (
                            <div className="text-[11px] text-muted-foreground truncate">
                              {[v.company, v.email].filter(Boolean).join(" · ")}
                            </div>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-xs font-medium">{v.view_count}x</div>
                          <div className="text-[11px] text-muted-foreground">
                            {Math.round(v.total_time_on_page_seconds / 60 * 10) / 10}min
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Optional NDA/passcode access gate (migration 0049) */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Share Link Protection</CardTitle>
            </CardHeader>
            <CardContent>
              <AccessGateSettings
                proposalId={proposal.id}
                initialEnabled={!!(p as unknown as { access_gate_enabled?: boolean }).access_gate_enabled}
                initialType={((p as unknown as { access_gate_type?: string }).access_gate_type === "nda" ? "nda" : "passcode")}
                initialNdaText={(p as unknown as { access_gate_nda_text?: string | null }).access_gate_nda_text ?? null}
              />
            </CardContent>
          </Card>

          {/* Fulfillment checklist (Task 10) — only exists once a contract
              has been signed on this proposal (see api/contracts POST). */}
          {(p.content as { fulfillment_tasks?: Array<{ id: string; title: string; status: "pending" | "done"; created_at: string; completed_at: string | null }> })?.fulfillment_tasks?.length ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Fulfillment Checklist</CardTitle>
                <CardDescription>Auto-generated when the contract was signed</CardDescription>
              </CardHeader>
              <CardContent>
                <FulfillmentTasksPanel
                  proposalId={proposal.id}
                  initialTasks={(p.content as { fulfillment_tasks: Array<{ id: string; title: string; status: "pending" | "done"; created_at: string; completed_at: string | null }> }).fulfillment_tasks}
                />
              </CardContent>
            </Card>
          ) : null}

          {/* E-signature via Documenso (Task 11) — only once a contract exists */}
          {linkedContract && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">E-Signature</CardTitle>
                <CardDescription>Send the contract for signature via Documenso</CardDescription>
              </CardHeader>
              <CardContent>
                <ESignaturePanel
                  contractId={linkedContract.id}
                  proposalId={proposal.id}
                  sponsorReady={sponsorReady}
                  needsFreeze={needsFreeze}
                  initialStatus={(linkedContract.signature_status as "not_sent" | "draft" | "pending" | "completed" | "rejected" | "cancelled") ?? "not_sent"}
                  initialSigningUrl={linkedContract.signing_url ?? null}
                  initialSignedPdfUrl={linkedContract.signed_pdf_url ?? null}
                />
              </CardContent>
            </Card>
          )}

          {/* Data-room-style document bundle (Task 9) */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Documents</CardTitle>
              <CardDescription>Attachments downloadable from the share page. The share page shows the frozen, approved version, so a document added after the wording was frozen appears there only after the proposal is approved and frozen again.</CardDescription>
            </CardHeader>
            <CardContent>
              <DocumentBundleManager
                proposalId={proposal.id}
                initialDocuments={(p.content as { document_bundle?: Array<{ url: string; path: string; name: string; size: number; uploaded_at: string }> })?.document_bundle ?? []}
              />
            </CardContent>
          </Card>

          {/* Inline image preview — shown at step 4 so you can review before going live */}
          {inlineImages.length > 0 && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <span className="text-lg">🖼️</span> Generated Images
                  <span className="ml-auto text-xs font-normal text-muted-foreground">{inlineImages.length} image{inlineImages.length !== 1 ? "s" : ""}</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {inlineImages.map((img, idx) => (
                  <div key={idx} className="rounded-lg overflow-hidden border border-slate-200">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={img.url}
                      alt={img.prompt ?? `Generated visual ${idx + 1}`}
                      className="w-full object-contain bg-slate-50"
                      style={{ maxHeight: 220 }}
                    />
                    {img.job_type && (
                      <div className="px-3 py-1.5 bg-slate-50 border-t text-xs text-slate-500 capitalize">
                        {img.job_type.replace(/_/g, " ")}
                      </div>
                    )}
                  </div>
                ))}
                <a
                  href="/media-generation"
                  className="block text-center text-xs text-indigo-600 hover:text-indigo-800 underline"
                >
                  Manage in Media Generation →
                </a>
              </CardContent>
            </Card>
          )}

          <ApprovalRoleGate>
            <ApprovalPanel proposalId={proposal.id} status={proposal.status} />
          </ApprovalRoleGate>
          {signatureLabel && (
            <p className="text-sm text-muted-foreground">Signature: {signatureLabel}</p>
          )}

          {/* Execution brief — internal use only, not shown on landing page */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <span className="text-lg">📋</span> Execution Brief
                <span className="ml-auto text-xs font-normal text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full">Interno</span>
              </CardTitle>
              <CardDescription className="text-xs">Estimativas de tempo, recursos e custo por estratégia. Não aparece na proposta pública.</CardDescription>
            </CardHeader>
            <CardContent>
              <ExecutionBriefPanel
                proposalId={proposal.id}
                initialBrief={(p.content as unknown as { execution_brief?: ExecutionBrief })?.execution_brief ?? null}
              />
            </CardContent>
          </Card>

          {canSendOutreach ? (
            <ApprovalRoleGate>
              <GenerateEmailPanel proposalId={proposal.id} />
            </ApprovalRoleGate>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>Outreach</CardTitle>
                <CardDescription>
                  {approvalExpired
                    ? "The new revision has to be approved before anyone can send."
                    : "Approve the proposal to draft an outreach email."}
                </CardDescription>
              </CardHeader>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <VersionHistoryPanel versions={(versions ?? []) as Parameters<typeof VersionHistoryPanel>[0]["versions"]} />
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Review History</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {approvals?.length
                ? approvals.map((a, i) => (
                    <div key={i} className="rounded-md border p-2">
                      <div className="flex justify-between">
                        <span className="font-medium">{a.decision}</span>
                        <span className="text-xs text-muted-foreground">{formatDate(a.created_at)}</span>
                      </div>
                      {a.comments ? (
                        <div className="text-xs text-muted-foreground mt-1">{a.comments}</div>
                      ) : null}
                    </div>
                  ))
                : <p className="text-muted-foreground">No reviews yet.</p>}
            </CardContent>
          </Card>

          {p.prompt_version && (
            <Card>
              <CardHeader><CardTitle>AI Generation</CardTitle></CardHeader>
              <CardContent className="text-xs text-muted-foreground space-y-1">
                <div>Generated {formatDate(p.created_at)}</div>
                <div className="flex gap-2 flex-wrap mt-2">
                  {p.strategy_variants?.length ? (
                    <span className="rounded-full bg-blue-100 text-blue-700 px-2 py-0.5 text-xs">
                      {p.strategy_variants.length} strategies
                    </span>
                  ) : null}
                  {p.pricing_tiers?.length ? (
                    <span className="rounded-full bg-green-100 text-green-700 px-2 py-0.5 text-xs">
                      {p.pricing_tiers.length} pricing tiers
                    </span>
                  ) : null}
                  {p.visual_prompts?.length ? (
                    <span className="rounded-full bg-purple-100 text-purple-700 px-2 py-0.5 text-xs">
                      {p.visual_prompts.length} visual prompts
                    </span>
                  ) : null}
                  {p.intelligence ? (
                    <span className="rounded-full bg-amber-100 text-amber-700 px-2 py-0.5 text-xs">
                      Intelligence
                    </span>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* Sponsorship Packages */}
      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            💼 Pacotes de Patrocínio
          </CardTitle>
          <CardDescription>
            Defina níveis de patrocínio (Prata, Ouro, Diamante) com preços e benefícios distintos para apresentar ao patrocinador.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ProposalPackages proposalId={proposal.id} />
        </CardContent>
      </Card>

      {/* A/B Test Panel */}
      <div className="mt-6">
        <ABTestPanel
          proposalId={proposal.id}
          initialConfig={abConfigParsed}
          initialMetrics={abMetrics}
        />
      </div>
    </>
  );
}

function renderSection(title: string, body?: string | null) {
  if (!body) return null;
  return (
    <div>
      <div className="font-medium text-sm">{title}</div>
      <p className="text-sm text-muted-foreground whitespace-pre-wrap mt-1">{body}</p>
    </div>
  );
}

const COMMERCIAL_FIELD_LABELS: Record<(typeof COMMERCIAL_CONTENT_KEYS)[number], string> = {
  title: "Title",
  executive_summary: "Executive summary",
  campaign_rationale: "Campaign rationale",
  sponsorship_value: "Sponsorship value",
  activation_plan: "Activation plan",
  deliverables: "Deliverables",
  investment_note: "Investment note",
  cta: "Call to action",
};

function commercialFieldText(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (Array.isArray(value)) {
    const parts = value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
    return parts.length > 0 ? parts.join("\n") : null;
  }
  return null;
}

type BarterTerms = {
  exchange_items?: Array<{ item_name: string; estimated_value_brl?: number | null; notes?: string }>;
  cash_portion_pct?: number;
  exchange_portion_pct?: number;
  structure_notes?: string;
};

/** Phase 2 piece 3 — structured barter deal-term suggestions, see lib/bedrock/prompts.ts barterTermsInstructionBlock(). */
function renderBarterTerms(terms?: BarterTerms) {
  if (!terms) return null;
  return (
    <div>
      <div className="font-medium text-sm">Barter deal terms</div>
      {(terms.cash_portion_pct !== undefined || terms.exchange_portion_pct !== undefined) && (
        <p className="text-sm text-muted-foreground mt-1">
          {terms.cash_portion_pct ?? "?"}% cash / {terms.exchange_portion_pct ?? "?"}% exchange
        </p>
      )}
      {terms.exchange_items && terms.exchange_items.length > 0 && (
        <ul className="text-sm text-muted-foreground list-disc ml-5 mt-1">
          {terms.exchange_items.map((it, i) => (
            <li key={i}>
              {it.item_name}
              {it.estimated_value_brl ? ` — ~R$${it.estimated_value_brl.toLocaleString("pt-BR")}` : ""}
              {it.notes ? ` (${it.notes})` : ""}
            </li>
          ))}
        </ul>
      )}
      {terms.structure_notes && (
        <p className="text-sm text-muted-foreground whitespace-pre-wrap mt-1">{terms.structure_notes}</p>
      )}
    </div>
  );
}
