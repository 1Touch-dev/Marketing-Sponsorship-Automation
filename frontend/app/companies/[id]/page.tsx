import { notFound } from "next/navigation";
import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/server";
import { resolveTenantId } from "@/lib/tenants/current";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Building2, Globe, Calendar, Tag, Users, Briefcase,
  TrendingUp, Brain, Target, ArrowLeft, Plus, Pencil,
  MapPin, Phone, Mail, Activity, FileText, Trophy
} from "lucide-react";
import { CompanyEditForm } from "./company-edit-form";
import { CompanyAIAnalysis } from "./company-ai-analysis";
import { InlineIndustryEdit } from "@/components/companies/inline-industry-edit";
import { InventorySuggestionPanel } from "@/components/companies/inventory-suggestion-panel";
import { DifferentiatorPanel } from "@/components/companies/differentiator-panel";
import { OpportunityGapPanel } from "@/components/companies/opportunity-gap-panel";
import { CostToServeCard } from "@/components/companies/cost-to-serve-card";
import { getCompanyCostToServe } from "@/lib/companies/cost-to-serve";
import { OutreachAgentPanel } from "@/components/agents/outreach-agent-panel";
import { WarmupStrategyPanel } from "@/components/companies/warmup-strategy-panel";
import { RefetchLogoButton } from "./refetch-logo-button";
import { DeleteCompanyButton } from "./delete-company-button";
import { RoleGate } from "@/components/auth/role-gate";
import { CompanyDetailTabs } from "@/components/companies/company-detail-tabs";
import { parseCompanySubTab, parseCompanyTab } from "@/lib/companies/detail-tabs";
import { LogoArtworkPanel } from "./logo-artwork-panel";

export const dynamic = "force-dynamic";

export default async function CompanyDetailPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams?: { tab?: string | string[]; sub?: string | string[] };
}) {
  const sb = supabaseAdmin();
  const tenantId = await resolveTenantId();

  const { data: company, error } = await sb
    .from("companies")
    .select("*")
    .eq("id", params.id)
    .eq("tenant_id", tenantId)
    .single();

  if (error || !company) return notFound();

  const costToServe = await getCompanyCostToServe(company.id);

  // Fetch related proposals
  const { data: proposals } = await sb
    .from("proposals")
    .select("id, title, status, created_at, content")
    .eq("company_id", company.id)
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(5);

  // Fetch related campaigns
  const { data: campaigns, error: campaignsError } = await sb
    .from("campaigns")
    .select("id, title, status, created_at")
    .eq("company_id", company.id)
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(5);

  // Fetch pipeline leads
  const { data: leads } = await sb
    .from("pipeline_leads" as "companies")
    .select("*")
    .eq("company_id", company.id)
    .eq("tenant_id" as "id", tenantId)
    .limit(5);

  const hasIntelligence = !!(company as Record<string, unknown>).full_intelligence || !!(company as Record<string, unknown>).intelligence;
  const intelligence = ((company as Record<string, unknown>).full_intelligence ?? (company as Record<string, unknown>).intelligence) as Record<string, unknown> | null;
  const tags = ((company as Record<string, unknown>).tags as string[]) || [];
  const segment = (company as Record<string, unknown>).segment as string | null;
  const companySize = (company as Record<string, unknown>).company_size as string | null;
  const businessType = (company as Record<string, unknown>).business_type as string | null;
  const contactName = (company as Record<string, unknown>).contact_name as string | null;
  const contactEmail = (company as Record<string, unknown>).contact_email as string | null;
  const contactPhone = (company as Record<string, unknown>).contact_phone as string | null;
  const competitors = ((company as Record<string, unknown>).competitors as string[]) || [];
  const pipelineStage = (company as Record<string, unknown>).pipeline_stage as string | null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={company.company_name}
        description={<InlineIndustryEdit companyId={company.id} currentIndustry={company.industry} />}
        actions={
          <div className="flex items-center gap-2">
            <Link href="/companies">
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4 mr-1" />
                All Companies
              </Button>
            </Link>
            <Link href={`/companies/${company.id}/brief`}>
              <Button variant="outline" size="sm">
                <FileText className="h-4 w-4 mr-1" />
                Buyer brief
              </Button>
            </Link>
            <Link href={`/campaigns?company=${company.id}`}>
              <Button variant="outline" size="sm">
                <Activity className="h-4 w-4 mr-1" />
                Campaigns
              </Button>
            </Link>
            <RoleGate permission="create_campaign">
              <Link href={`/campaigns?company=${company.id}`}>
                <Button size="sm">
                  <Plus className="h-4 w-4 mr-1" />
                  New Campaign
                </Button>
              </Link>
            </RoleGate>
            <RoleGate permission="create_proposal">
              <Link href={`/proposals/new?company_id=${company.id}`}>
                <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white">
                  <FileText className="h-4 w-4 mr-1" />
                  Create Proposal
                </Button>
              </Link>
            </RoleGate>
            <RoleGate permission="delete_company">
              <DeleteCompanyButton companyId={company.id} companyName={company.company_name} />
            </RoleGate>
          </div>
        }
      />

      <LogoArtworkPanel companyId={company.id} />

      <CompanyDetailTabs
        initialTab={parseCompanyTab(searchParams?.tab)}
        overview={
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              {/* Company info cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <InfoCard icon={<Building2 className="h-4 w-4 text-blue-500" />} label="Status" value={<StatusBadge status={company.status} />} />
                <InfoCard icon={<Tag className="h-4 w-4 text-purple-500" />} label="Segment" value={segment ? <Badge variant="outline" className="capitalize">{segment}</Badge> : <span className="text-muted-foreground text-sm">—</span>} />
                <InfoCard icon={<Briefcase className="h-4 w-4 text-green-500" />} label="Size" value={companySize ? <Badge variant="outline" className="capitalize">{companySize}</Badge> : <span className="text-muted-foreground text-sm">—</span>} />
                <InfoCard icon={<Users className="h-4 w-4 text-orange-500" />} label="Type" value={businessType ? <Badge variant="outline">{businessType}</Badge> : <span className="text-muted-foreground text-sm">—</span>} />
              </div>

              {/* Tags */}
              {tags.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {tags.map((tag: string) => (
                    <Badge key={tag} variant="secondary" className="text-xs">
                      <Tag className="h-3 w-3 mr-1" />
                      {tag}
                    </Badge>
                  ))}
                </div>
              )}

              {/* Notes */}
              {company.notes && (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm text-muted-foreground uppercase tracking-wide">Notes</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm text-muted-foreground whitespace-pre-wrap">{company.notes}</p>
                  </CardContent>
                </Card>
              )}

              {/* Pipeline */}
              {leads && leads.length > 0 && (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm text-muted-foreground uppercase tracking-wide">Pipeline</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {leads.map((l) => (
                      <div key={(l as Record<string, unknown>).id as string} className="flex items-center justify-between p-2 rounded-md bg-muted/50">
                        <span className="text-sm truncate">{(l as Record<string, unknown>).title as string}</span>
                        <Badge variant="outline" className="text-xs capitalize">{((l as Record<string, unknown>).stage as string)?.replace("_", " ")}</Badge>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}
            </div>

            <div className="space-y-4">
              {/* Contact info */}
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm text-muted-foreground uppercase tracking-wide flex items-center justify-between">
                    <span className="flex items-center gap-2">
                      {company.logo_url && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={company.logo_url} alt={`${company.company_name} logo`} className="h-8 w-8 rounded border bg-white object-contain" />
                      )}
                      Contact
                    </span>
                    <RoleGate permission="edit_company">
                      <RefetchLogoButton
                        companyId={company.id}
                        website={company.website}
                        companyName={company.company_name}
                      />
                    </RoleGate>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {company.website && (
                    <div className="flex items-center gap-2">
                      <Globe className="h-4 w-4 text-muted-foreground shrink-0" />
                      <a href={company.website} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline truncate">
                        {company.website.replace(/^https?:\/\//, "")}
                      </a>
                    </div>
                  )}
                  {contactName && (
                    <div className="flex items-center gap-2">
                      <Users className="h-4 w-4 text-muted-foreground shrink-0" />
                      <span>{contactName}</span>
                    </div>
                  )}
                  {contactEmail && (
                    <div className="flex items-center gap-2">
                      <Mail className="h-4 w-4 text-muted-foreground shrink-0" />
                      <a href={`mailto:${contactEmail}`} className="text-blue-600 hover:underline">{contactEmail}</a>
                    </div>
                  )}
                  {contactPhone && (
                    <div className="flex items-center gap-2">
                      <Phone className="h-4 w-4 text-muted-foreground shrink-0" />
                      <span>{contactPhone}</span>
                    </div>
                  )}
                  {company.country && (
                    <div className="flex items-center gap-2">
                      <MapPin className="h-4 w-4 text-muted-foreground shrink-0" />
                      <span>{company.country}</span>
                    </div>
                  )}
                  {company.created_at && (
                    <div className="flex items-center gap-2">
                      <Calendar className="h-4 w-4 text-muted-foreground shrink-0" />
                      <span className="text-muted-foreground">Added {new Date(company.created_at).toLocaleDateString("pt-BR")}</span>
                    </div>
                  )}
                  {pipelineStage && (
                    <div className="flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-muted-foreground shrink-0" />
                      <Badge variant="outline" className="capitalize text-xs">{pipelineStage.replace("_", " ")}</Badge>
                    </div>
                  )}
                  {(!contactName && !contactEmail && !contactPhone) && (
                    <p className="text-muted-foreground text-xs">No contact info — add via edit form</p>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        }
        crm={
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Pencil className="h-4 w-4" />
                Company Details
              </CardTitle>
            </CardHeader>
            <CardContent>
              <CompanyEditForm company={company as Record<string, unknown>} />
            </CardContent>
          </Card>
        }
        intelligence={
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <CompanyAIAnalysis
                companyId={company.id}
                companyName={company.company_name}
                industry={company.industry}
                website={company.website}
                notes={company.notes}
                hasIntelligence={hasIntelligence}
                intelligence={intelligence}
                intelligenceUpdatedAt={(company as Record<string, unknown>).intelligence_updated_at as string | null}
                competitors={competitors}
                initialSubTab={parseCompanySubTab(searchParams?.sub)}
              />

              {competitors.length > 0 && (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base flex items-center gap-2">
                      <Target className="h-4 w-4 text-red-500" />
                      Competitors Identified
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="flex flex-wrap gap-2">
                      {(competitors as string[]).map((c, i) => (
                        <Badge key={i} variant="destructive" className="text-xs opacity-80">{c}</Badge>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>

            <div className="space-y-4">
              {intelligence && (intelligence.coritiba_fit_score !== undefined || intelligence.sponsorship_fit_score !== undefined) && (() => {
                const fitScore = intelligence.coritiba_fit_score ?? intelligence.sponsorship_fit_score;
                const scoreNum = typeof fitScore === "number" ? fitScore : Number(fitScore);
                const rationale = intelligence.coritiba_fit_rationale as string | undefined;
                const colorClass = scoreNum >= 8
                  ? "bg-green-50 border-green-200 dark:bg-green-900/20 dark:border-green-800"
                  : scoreNum >= 5
                  ? "bg-amber-50 border-amber-200 dark:bg-amber-900/20 dark:border-amber-800"
                  : "bg-red-50 border-red-200 dark:bg-red-900/20 dark:border-red-800";
                const badgeClass = scoreNum >= 8
                  ? "bg-green-600 text-white"
                  : scoreNum >= 5
                  ? "bg-amber-500 text-white"
                  : "bg-red-500 text-white";
                const labelClass = scoreNum >= 8
                  ? "text-green-700 dark:text-green-400"
                  : scoreNum >= 5
                  ? "text-amber-700 dark:text-amber-400"
                  : "text-red-700 dark:text-red-400";
                return (
                  <Card className={`border ${colorClass}`}>
                    <CardHeader className="pb-2">
                      <CardTitle className={`text-sm uppercase tracking-wide flex items-center gap-2 ${labelClass}`}>
                        <Trophy className="h-4 w-4" />
                        Sponsorship Fit
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <div className="flex items-center gap-3">
                        <span className={`text-3xl font-bold rounded-full h-14 w-14 flex items-center justify-center shrink-0 ${badgeClass}`}>
                          {scoreNum}
                        </span>
                        <div>
                          <p className={`text-xs font-medium ${labelClass}`}>Score out of 10</p>
                          <p className={`text-xs mt-0.5 ${labelClass}`}>
                            {scoreNum >= 8 ? "Excellent fit" : scoreNum >= 5 ? "Good potential" : "Low priority"}
                          </p>
                        </div>
                      </div>
                      {rationale && (
                        <p className={`text-xs leading-relaxed ${labelClass}`}>{rationale}</p>
                      )}
                    </CardContent>
                  </Card>
                );
              })()}

              <InventorySuggestionPanel companyId={company.id} companyName={company.company_name} />
              <DifferentiatorPanel companyId={company.id} companyName={company.company_name} />
              <OpportunityGapPanel companyId={company.id} companyName={company.company_name} />
              <CostToServeCard data={costToServe} />
            </div>
          </div>
        }
        outreach={
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <OutreachAgentPanel companyId={company.id} companyName={company.company_name} />
              <WarmupStrategyPanel companyId={company.id} />
            </div>

            <div className="space-y-4">
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm text-muted-foreground uppercase tracking-wide flex items-center justify-between">
                    <span>Proposals ({proposals?.length ?? 0})</span>
                    <Link href={`/proposals?company=${company.id}`} className="text-blue-600 hover:underline text-xs normal-case">View all</Link>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {proposals && proposals.length > 0 ? proposals.map((p) => (
                    <Link key={p.id} href={`/proposals/${p.id}`} title={p.title || "Untitled"} className="flex items-center justify-between gap-2 p-2 rounded-md hover:bg-muted transition-colors group">
                      <span className="text-sm truncate min-w-0">{p.title || "Untitled"}</span>
                      <StatusBadge status={p.status} />
                    </Link>
                  )) : (
                    <p className="text-sm text-muted-foreground">No proposals yet</p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm text-muted-foreground uppercase tracking-wide flex items-center justify-between">
                    <span>Campaigns ({campaigns?.length ?? 0})</span>
                    <Link href={`/campaigns?company=${company.id}`} className="text-blue-600 hover:underline text-xs normal-case">View all</Link>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {campaignsError ? (
                    <p role="alert" className="text-sm text-destructive">Couldn&apos;t load campaigns</p>
                  ) : campaigns && campaigns.length > 0 ? campaigns.map((c) => (
                    <Link key={c.id} href={`/campaigns/${c.id}`} title={c.title || "Untitled"} className="flex items-center justify-between gap-2 p-2 rounded-md hover:bg-muted transition-colors">
                      <span className="text-sm truncate min-w-0">{c.title || "Untitled"}</span>
                      <StatusBadge status={c.status} />
                    </Link>
                  )) : (
                    <p className="text-sm text-muted-foreground">No campaigns yet</p>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        }
      />
    </div>
  );
}

function InfoCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg border bg-card p-3 space-y-1">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </div>
      <div>{value}</div>
    </div>
  );
}
