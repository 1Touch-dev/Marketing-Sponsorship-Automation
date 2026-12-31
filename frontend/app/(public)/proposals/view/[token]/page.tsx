import { supabaseAdmin } from "@/lib/supabase/server";
import { isExpired } from "@/lib/proposals/expiry";
import { getTenantById } from "@/lib/tenants/current";
import { loadSponsorClaims } from "@/lib/claims/sponsor-claims";
import { CORITIBA_TENANT_ID } from "@/lib/tenants/types";
import { notFound } from "next/navigation";
import { ProposalLandingPage } from "@/components/proposals/proposal-landing-page";
import type { ProposalContent } from "@/types/database";
import type { CompanyIntelligence } from "@/lib/ai/schemas";
import { fetchProposalImagesForLanding } from "@/lib/proposals/fetch-proposal-images";
import { PrintButton } from "@/app/proposals/[id]/view/print-button";
import { PhoneCall, Calendar, ThumbsUp } from "lucide-react";
import Image from "next/image";
import { LeadInterestForm } from "./lead-interest-form";
import { ProposalRoiSection } from "./roi-section";
import { getProposalRoiData } from "@/lib/proposals/roi";
import { FulfillmentSection } from "./fulfillment-section";
import { getProposalFulfillmentData } from "@/lib/proposals/fulfillment";
import { PdfDownloadButton } from "./pdf-download-button";
import { ViewTracker } from "./view-tracker";
import { ScrollProgressBar } from "./scroll-progress-bar";
import { AccessGateForm } from "./access-gate-form";
import { cookies } from "next/headers";
import { gateCookieName, verifyGateToken } from "@/lib/proposals/access-gate";
import { sponsorMayRead, sponsorContent, sponsorIntelligence } from "@/lib/portal/safe-view";
import { approvalIsBroken, loadFrozenRevisions, withFrozen } from "@/lib/proposals/frozen";
import { ProposalNotReady } from "@/components/proposals/proposal-not-ready";
import { getCurrentPlatformUser } from "@/lib/auth/server-permission";
import {
  abCookieName,
  applyAbDisplay,
  parseProposalAbConfig,
  resolveProposalAb,
} from "@/lib/proposals/ab-test";

export const dynamic = "force-dynamic";

/** The browser tab title: a <title> written inside the page body was not picked up, so the tab stayed empty. */
export async function generateMetadata({ params }: { params: { token: string } }) {
  const { data } = await supabaseAdmin()
    .from("proposals")
    .select("title, status, companies(company_name)")
    .eq("share_token", params.token)
    .maybeSingle();
  if (!data || data.status === "rejected") return { title: "Proposta" };
  const co = Array.isArray(data.companies) ? data.companies[0] : data.companies;
  return { title: `${data.title}${co?.company_name ? ` — ${co.company_name}` : ""}`, robots: { index: false, follow: false } };
}

/**
 * Public shareable proposal landing page.
 * Accessible via: /proposals/view/[token]
 * No authentication required — share_token acts as the access key.
 */
export default async function PublicProposalViewPage({
  params,
  searchParams,
}: {
  params: { token: string };
  searchParams?: { v?: string };
}) {
  const sb = supabaseAdmin();

  const { data: proposal } = await sb
    .from("proposals")
    .select("*, companies(*), campaigns(title, summary)")
    .eq("share_token", params.token)
    .maybeSingle();

  if (!proposal) notFound();

  if (proposal.status === "rejected") notFound();

  const tenantId = (proposal as { tenant_id: string }).tenant_id;
  const staff = await getCurrentPlatformUser();
  const tenant = await getTenantById(tenantId);
  const isCoritiba = tenantId === CORITIBA_TENANT_ID;
  const clubName = tenant?.club_facts.short_name ?? tenant?.club_facts.club_name ?? "o clube";
  // Coritiba's known-good asset path — not trusting the DB's crest_url for
  // this tenant since migration 0047 seeded a mismatched extension (.svg,
  // no such file); other tenants use whatever they've actually configured.
  const crestUrl = isCoritiba ? "/brand/coritiba_logo.png" : (tenant?.branding.crest_url ?? null);

  const previewV =
    searchParams?.v === "A" || searchParams?.v === "B" ? searchParams.v : null;
  const isClubStaff = Boolean(staff && staff.tenant_id === tenantId);
  const internalViewHref = isClubStaff
    ? `/proposals/${proposal.id}/view${previewV ? `?v=${previewV}` : ""}`
    : null;

  // Past its expiry date the sponsor no longer sees the offer, only a notice (staff keep the internal view).
  const expiresAt = (proposal as { expires_at?: string | null }).expires_at;
  if (isExpired(expiresAt)) {
    return (
      <>
        <title>Proposta expirada</title>
        <ProposalNotReady reason="expired" clubName={clubName} crestUrl={crestUrl} internalHref={internalViewHref} />
      </>
    );
  }

  // Only a proposal the club has approved (with frozen wording) is the sponsor's to read. Staff preview lives on the
  // internal view (/proposals/[id]/view); anyone opening a non-ready public link gets a clear not-ready page.
  if (!sponsorMayRead(proposal as { status: string; approved_revision_id?: string | null })) {
    return (
      <>
        <title>Proposta ainda não disponível</title>
        <ProposalNotReady
          reason="not_approved"
          clubName={clubName}
          crestUrl={crestUrl}
          internalHref={internalViewHref}
        />
      </>
    );
  }
  // What the sponsor reads is the frozen revision that was approved, not text edited since (lib/proposals/frozen.ts).
  const frozenRevisions = await loadFrozenRevisions(sb, tenantId, [proposal as { id: string; approved_revision_id?: string | null }]);
  if (approvalIsBroken(proposal as { approved_revision_id?: string | null }, frozenRevisions.get(proposal.id))) notFound();
  const shownProposal = withFrozen(proposal as Record<string, unknown>, frozenRevisions.get(proposal.id));
  const sponsorClaims = await loadSponsorClaims(sb, tenantId);

  const abConfig = parseProposalAbConfig(
    (proposal as { ab_test_config?: unknown }).ab_test_config,
  );
  const cookieStore = cookies();
  const cookieVariant = abConfig
    ? cookieStore.get(abCookieName(proposal.id))?.value ?? null
    : null;
  const ab = resolveProposalAb({
    config: abConfig,
    previewV,
    cookieVariant,
  });
  const defaultCta = "Tenho Interesse";
  const display = applyAbDisplay({
    config: abConfig,
    applyVariant: ab.applyVariant,
    originalTitle: String((shownProposal as { title?: string }).title ?? proposal.title ?? ""),
    defaultCta,
  });
  const ctaText = display.ctaText ?? defaultCta;
  const heroTitle = display.heroTitle;

  const approvedImages = await fetchProposalImagesForLanding(proposal.id);
  const roi = await getProposalRoiData(sb, {
    id: proposal.id,
    match_id: (proposal as unknown as { match_id?: string | null }).match_id,
    approved_at: proposal.approved_at,
    created_at: proposal.created_at,
  });
  const fulfillment = await getProposalFulfillmentData(sb, {
    id: proposal.id,
    match_id: (proposal as unknown as { match_id?: string | null }).match_id,
    approved_at: proposal.approved_at,
    created_at: proposal.created_at,
  });

  const { data: packages } = await sb
    .from("proposal_packages")
    .select("id, name, description, price_brl, benefits, inventory_items, sort_order")
    .eq("proposal_id", proposal.id)
    .eq("active", true)
    .order("sort_order", { ascending: true });

  type EnrichedProposal = typeof proposal & {
    companies: {
      company_name: string;
      industry?: string | null;
      website?: string | null;
      country?: string | null;
      logo_url?: string | null;
    } | null;
    campaigns: { title: string; summary?: string | null } | null;
    intelligence?: CompanyIntelligence | null;
    share_token?: string | null;
  };

  const p = shownProposal as unknown as EnrichedProposal & {
    meeting_link?: string | null;
    access_gate_enabled?: boolean;
    access_gate_type?: "passcode" | "nda";
    access_gate_nda_text?: string | null;
  };
  const company = p.companies;
  // Trim so legacy "" rows still fall back to mailto (?? alone would not).
  const meetingHref = p.meeting_link?.trim() || null;

  // Optional NDA/passcode gate (migration 0049) — checked server-side so
  // gated content never reaches the initial HTML response for a browser
  // that hasn't passed the gate, rather than just hiding it client-side.
  if (p.access_gate_enabled) {
    const gatePassed = verifyGateToken(params.token, cookieStore.get(gateCookieName(params.token))?.value);
    if (!gatePassed) {
      return (
        <AccessGateForm
          token={params.token}
          type={p.access_gate_type === "nda" ? "nda" : "passcode"}
          ndaText={p.access_gate_nda_text ?? null}
          companyName={company?.company_name ?? ""}
          clubName={clubName}
          crestUrl={crestUrl}
        />
      );
    }
  }

  if (shownProposal.approval_frozen !== true) {
    return (
      <>
        <title>Proposta ainda não disponível</title>
        <ProposalNotReady
          reason="not_frozen"
          clubName={clubName}
          crestUrl={crestUrl}
          internalHref={internalViewHref}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen w-full bg-white pb-44 sm:pb-24 print:pb-0">
      <title>{p.title} — {company?.company_name ?? clubName}</title>
      {!staff && (
        <ViewTracker proposalId={p.id} token={params.token} variant={ab.trackVariant ?? "A"} />
      )}
      {/* ─── Minimal branded header — print:hidden ─── */}
      <div className="sticky top-0 z-[60] w-full bg-white/95 backdrop-blur-md border-b border-slate-100 px-6 py-3 print:hidden">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            {crestUrl && (
              <Image
                src={crestUrl}
                alt={clubName}
                width={30}
                height={32}
                className="object-contain"
              />
            )}
            <div>
              <div className="text-sm font-bold text-slate-800 tracking-tight">
                Proposta de Patrocínio
              </div>
              {company?.company_name && (
                <div className="text-xs text-slate-400 font-medium">
                  Preparado para {company.company_name}
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {ab.preview && ab.applyVariant && (
              <span className="print:hidden inline-flex items-center rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-semibold px-2 py-0.5 border border-indigo-200">
                Preview {ab.applyVariant}
              </span>
            )}
            <PrintButton label="Salvar como PDF" />
          </div>
        </div>
      </div>
      <ScrollProgressBar />

      {/* ─── Main landing page content ─── */}
      <ProposalLandingPage
        proposal={{
          id: p.id,
          title: heroTitle,
          status: p.status,
          version: p.version,
          created_at: p.created_at,
          // Only what a sponsor may read: the club's internal cost estimates and any other stray keys stay behind.
          content: (() => {
            const base = sponsorContent(p.content) as ProposalContent;
            if (abConfig?.element === "hero_text" && ab.applyVariant) {
              return { ...base, title: heroTitle };
            }
            return base;
          })(),
          strategy_variants: [],
          pricing_tiers: [],
          visual_prompts: p.visual_prompts,
          intelligence: sponsorIntelligence(p.intelligence) as unknown as CompanyIntelligence | null,
          share_token: p.share_token,
        }}
        company={{
          company_name: company?.company_name ?? "",
          industry: company?.industry,
          website: company?.website,
          country: company?.country,
          logo_url: company?.logo_url,
        }}
        approvedImages={approvedImages}
        adminMode={false}
        expiresAt={(p as unknown as { expires_at?: string | null }).expires_at ?? null}
        tenant={{
          isCoritiba,
          clubName,
          clubFullName: tenant?.club_facts.club_name ?? clubName,
          crestUrl,
          stadiumName: tenant?.club_facts.stadium_name,
          city: tenant?.club_facts.city,
          state: tenant?.club_facts.state,
          claims: sponsorClaims.claims,
        }}
        packages={(packages ?? []).map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          price_brl: p.price_brl,
          benefits: Array.isArray(p.benefits) ? p.benefits : [],
          inventory_items: (p.inventory_items as Record<string, unknown>[]) ?? [],
        }))}
      />

      {/* ─── Real-time ROI dashboard — only renders when real reach data exists ─── */}
      <ProposalRoiSection roi={roi} clubName={clubName} />
      <FulfillmentSection fulfillment={fulfillment} />

      {/* ─── Lead Capture Form — before sticky CTA ─── */}
      <LeadInterestForm
        proposalId={p.id}
        token={params.token}
        companyName={company?.company_name ?? ""}
        clubName={clubName}
        variant={ab.trackVariant}
      />

      {/* ─── Sponsor CTA strip — fixed at bottom ─── */}
      <div className="print:hidden fixed bottom-0 left-0 right-0 z-50 bg-gradient-to-r from-[#003300] via-[#006B3F] to-[#004d00] backdrop-blur-md border-t border-green-700/50 px-4 py-3.5 flex flex-wrap items-center justify-center gap-3 shadow-[0_-4px_30px_rgba(0,107,63,0.3)]">
        <span className="text-white/80 text-sm font-medium mr-2 hidden sm:inline">
          Interessado nesta proposta?
        </span>
        {isCoritiba ? (
          <>
            <a
              href="#interesse"
              className="inline-flex items-center gap-2 rounded-full bg-white text-[#006B3F] hover:bg-green-50 px-5 py-2.5 text-sm font-bold transition-all shadow-lg hover:shadow-xl hover:scale-[1.02]"
            >
              <ThumbsUp className="h-4 w-4" />
              {ctaText}
            </a>
            <a
              href="mailto:patrocinios@coritiba.com.br?subject=Interesse%20em%20Patrocínio%20Coritiba%20FC"
              className="inline-flex items-center gap-2 rounded-full bg-white/10 hover:bg-white/20 border border-white/25 text-white px-5 py-2.5 text-sm font-semibold transition-all hover:scale-[1.02]"
            >
              <PhoneCall className="h-4 w-4" />
              Falar com nossa equipe
            </a>
            <a
              href={meetingHref ?? `mailto:patrocinios@coritiba.com.br?subject=Reunião%20-%20${encodeURIComponent(p.title)}`}
              target={meetingHref ? "_blank" : undefined}
              rel={meetingHref ? "noopener noreferrer" : undefined}
              className="inline-flex items-center gap-2 rounded-full bg-white/10 hover:bg-white/20 border border-white/25 text-white px-5 py-2.5 text-sm font-semibold transition-all hover:scale-[1.02]"
            >
              <Calendar className="h-4 w-4" />
              Agendar Reunião
            </a>
          </>
        ) : (
          // No tenant-configured contact channel (phone/email) exists yet for
          // a non-Coritiba tenant — the lead capture form below is the real
          // channel; only surface a meeting link if one is actually set on
          // this proposal, rather than fabricating a contact address.
          meetingHref && (
            <a
              href={meetingHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-full bg-white text-[#006B3F] hover:bg-green-50 px-5 py-2.5 text-sm font-bold transition-all shadow-lg hover:shadow-xl hover:scale-[1.02]"
            >
              <Calendar className="h-4 w-4" />
              Agendar Reunião
            </a>
          )
        )}
        <PdfDownloadButton />
      </div>
    </div>
  );
}
