import { supabaseAdmin } from "@/lib/supabase/server";
import { resolveTenantId, getTenantById } from "@/lib/tenants/current";
import { loadSponsorClaims } from "@/lib/claims/sponsor-claims";
import { CORITIBA_TENANT_ID } from "@/lib/tenants/types";
import { notFound } from "next/navigation";
import { ProposalCMSEditor } from "@/components/proposals/proposal-cms-editor";
import { PrintButton } from "./print-button";
import { ShareLinkDisplay } from "./share-link-display";
import type { ProposalContent } from "@/types/database";
import type { StrategyVariant, PricingTier, CompanyIntelligence } from "@/lib/ai/schemas";
import { fetchProposalImagesForLanding } from "@/lib/proposals/fetch-proposal-images";
import { isPublicShareReady, loadFrozenRevisions, needsBaselineFreeze } from "@/lib/proposals/frozen";
import { resolveStaffAbPreview } from "@/lib/proposals/ab-test";
import Link from "next/link";
import { ArrowLeft, PhoneCall, Calendar, ThumbsUp, Shield } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function ProposalViewPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams?: { v?: string };
}) {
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
    .select("*, companies(id, company_name, industry, website, country, logo_url), campaigns(title, summary)")
    .eq("id", params.id)
    .eq("tenant_id", tenantId)
    .maybeSingle();

  if (!proposal) notFound();

  const approvedImages = await fetchProposalImagesForLanding(proposal.id);

  type EnrichedProposal = typeof proposal & {
    companies: {
      company_name: string;
      industry?: string | null;
      website?: string | null;
      country?: string | null;
      logo_url?: string | null;
      id?: string;
    } | null;
    campaigns: { title: string; summary?: string | null } | null;
    strategy_variants?: StrategyVariant[] | null;
    pricing_tiers?: PricingTier[] | null;
    visual_prompts?: unknown[] | null;
    intelligence?: CompanyIntelligence | null;
    share_token?: string | null;
  };

  const p = proposal as EnrichedProposal;
  const company = p.companies;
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
  const baseHeroTitle = String(
    ((p.content as Record<string, unknown> | null)?.title as string | undefined) || p.title || "",
  );
  const staffAb = resolveStaffAbPreview({
    rawConfig: (proposal as { ab_test_config?: unknown }).ab_test_config,
    queryV: searchParams?.v ?? null,
    originalTitle: baseHeroTitle,
    defaultCta: "Tenho Interesse",
  });
  const ctaText = staffAb.ctaText;

  return (
    <div className="min-h-screen bg-white pb-24">
      {/* ─── Admin controls bar — print:hidden, sticky ─── */}
      <div className="sticky top-0 z-[60] print:hidden">
        <div className="flex items-center justify-between bg-slate-900/95 backdrop-blur-md border-b border-slate-700/50 px-5 py-2.5">
          <div className="flex items-center gap-3 flex-wrap">
            <Link
              href={`/proposals/${proposal.id}`}
              className="flex items-center gap-1.5 text-sm text-slate-300 hover:text-white transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">Voltar para proposta</span>
            </Link>
            <div className="hidden sm:block h-4 w-px bg-slate-700" />
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <Shield className="h-3 w-3" />
              <span>Modo Interno</span>
            </div>
            {staffAb.config && (
              <div className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 p-0.5 text-xs">
                <Link
                  href={`/proposals/${proposal.id}/view`}
                  className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                    !staffAb.preview
                      ? "bg-slate-600 text-white"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  Original
                </Link>
                {(["A", "B"] as const).map((v) => (
                  <Link
                    key={v}
                    href={`/proposals/${proposal.id}/view?v=${v}`}
                    className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                      staffAb.preview?.variant === v
                        ? "bg-indigo-600 text-white"
                        : "text-slate-300 hover:text-white"
                    }`}
                  >
                    Variant {v}
                  </Link>
                ))}
              </div>
            )}
            {staffAb.preview && (
              <span className="inline-flex items-center rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-semibold px-2 py-0.5 border border-indigo-200">
                Preview {staffAb.preview.variant}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <ShareLinkDisplay
              proposalId={proposal.id}
              shareToken={p.share_token ?? null}
              sponsorReady={sponsorReady}
              needsFreeze={needsFreeze}
            />
            <PrintButton proposalId={proposal.id} exportType="pdf_print" />
          </div>
        </div>
      </div>

      {/* ─── Main content: CMS editor wraps the professional landing page ─── */}
      <div className="w-full">
        <ProposalCMSEditor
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
          abPreview={
            staffAb.preview
              ? {
                  variant: staffAb.preview.variant,
                  element: staffAb.preview.element,
                  heroTitle: staffAb.preview.heroTitle,
                }
              : null
          }
          company={{
            company_name: company?.company_name ?? "",
            industry: company?.industry,
            website: company?.website,
            country: company?.country,
            logo_url: company?.logo_url,
          }}
          campaign={p.campaigns}
          approvedImages={approvedImages}
          companyId={company?.id as string | undefined}
          tenant={tenantDisplay}
        />
      </div>

      {/* ─── Sponsor CTA strip — fixed at bottom ─── */}
      <div className="print:hidden fixed bottom-0 left-0 right-0 z-50 bg-gradient-to-r from-[#003A2D] via-[#005742] to-[#00412F] backdrop-blur-md border-t border-green-700/50 px-4 py-3.5 flex flex-wrap items-center justify-center gap-3 shadow-[0_-4px_30px_rgba(0,107,63,0.3)]">
        <span className="text-white/80 text-sm font-medium mr-2 hidden sm:inline">
          Interessado nesta proposta?
        </span>
        {sponsorReady && p.share_token && (
          <a
            href={`/proposals/view/${p.share_token}#interesse`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-full bg-white text-[#005742] hover:bg-green-50 px-5 py-2.5 text-sm font-bold transition-all shadow-lg hover:shadow-xl hover:scale-[1.02]"
          >
            <ThumbsUp className="h-4 w-4" />
            {ctaText}
          </a>
        )}
        <a
          href="mailto:patrocinios@coritiba.com.br?subject=Interesse%20em%20Patrocínio%20Coritiba%20FC"
          className="inline-flex items-center gap-2 rounded-full bg-white/10 hover:bg-white/20 border border-white/25 text-white px-5 py-2.5 text-sm font-semibold transition-all hover:scale-[1.02]"
        >
          <PhoneCall className="h-4 w-4" />
          Falar com nossa equipe
        </a>
        <a
          href="https://calendly.com/coritiba-patrocinios"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-full bg-white/10 hover:bg-white/20 border border-white/25 text-white px-5 py-2.5 text-sm font-semibold transition-all hover:scale-[1.02]"
        >
          <Calendar className="h-4 w-4" />
          Agendar Reunião
        </a>
      </div>
    </div>
  );
}
