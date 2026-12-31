import Link from "next/link";
import { loadMetrics } from "@/lib/metrics/load";
import { supabaseAdmin } from "@/lib/supabase/server";
import { resolveTenantId } from "@/lib/tenants/current";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { formatDate, truncate } from "@/lib/utils";
import { FileText, Zap, Mail, Filter } from "lucide-react";
import { ApprovalsViewToggle } from "./approvals-view-toggle";
import { CampaignBulkList } from "./campaign-bulk-list";
import { HumanInTheLoopBadge } from "@/components/shared/human-in-the-loop-badge";
import type { ApprovalItem } from "./approvals-card-view";
import { APPROVAL_EXPIRED_REASON } from "@/lib/proposals/approval-guard";
import { loadBoundCampaignRevisions } from "@/lib/campaigns/revision-store";
import { campaignStatusPresentation } from "@/lib/campaigns/revisions";

export const dynamic = "force-dynamic";

type ApprovalProposal = {
  id: string;
  title: string;
  status: string;
  version: number;
  updated_at: string;
  company_id: string;
  content_md?: string | null;
  status_reason?: string | null;
  companies: { company_name: string; contact_email?: string | null } | null;
};

type ApprovalCampaign = {
  id: string;
  title: string;
  status: string;
  created_at: string;
  company_id: string;
  companies: { company_name: string } | null;
};

type ApprovalEmail = {
  id: string;
  subject: string;
  status: string;
  created_at: string;
  proposal_id: string | null;
  body_html?: string | null;
  proposals: { id: string; title: string; companies: { company_name: string } | null } | null;
};

export default async function ApprovalsPage({
  searchParams,
}: {
  searchParams: { type?: string; status?: string };
}) {
  const sb = supabaseAdmin();
  const tenantId = await resolveTenantId();

  // Found in the 2026-09-23 UX audit: the headline "N items" and per-section
  // "(N)" counts below were computed from `.length` of these same queries,
  // which are capped at .limit(100)/.limit(50)/.limit(50) for display
  // performance — so the count silently equaled "whatever fit under the
  // cap," not the real total. Confirmed live: 169 real campaigns sit in
  // status draft/selected, but the page reported "50" (the campaigns
  // fetch's own limit) and the /agents page's independent count of the same
  // statuses (169, uncapped) disagreed as a result. Real counts now come
  // from separate {count:"exact", head:true} queries that don't fetch or
  // cap any rows.
  const [
    proposalsResult,
    campaignsResult,
    emailsResult,
    proposalsCountResult,
    campaignsCountResult,
    emailsCountResult,
  ] = await Promise.all([
    sb
      .from("proposals")
      .select("id, title, status, version, updated_at, company_id, content_md, status_reason, companies(company_name, contact_email)")
      .eq("tenant_id", tenantId)
      .in("status", ["under_review", "revision_requested", "draft", "approved"])
      .order("updated_at", { ascending: false })
      .limit(100),
    sb
      .from("campaigns")
      .select("id, title, status, created_at, company_id, companies(company_name)")
      .eq("tenant_id", tenantId)
      .in("status", ["draft", "selected"])
      .order("created_at", { ascending: false })
      .limit(50),
    sb
      .from("emails")
      .select("id, subject, status, created_at, proposal_id, body_html, proposals(id, title, companies(company_name))")
      .eq("tenant_id", tenantId)
      .in("status", ["draft", "pending_approval", "approved"])
      .order("created_at", { ascending: false })
      .limit(50),
    sb.from("proposals").select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId).in("status", ["under_review", "revision_requested", "draft", "approved"]),
    sb.from("campaigns").select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId).in("status", ["draft", "selected"]),
    sb.from("emails").select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId).in("status", ["draft", "pending_approval", "approved"]),
  ]);

  const proposals = proposalsResult.data;
  const campaigns = campaignsResult.data;
  const emails = emailsResult.data;
  const totalProposalsReal = proposalsCountResult.count;
  const totalCampaignsReal = campaignsCountResult.count;
  const totalEmailsReal = emailsCountResult.count;

  const campaignRows = (campaigns as unknown as ApprovalCampaign[] | null) ?? [];
  const boundByCampaign = await loadBoundCampaignRevisions(sb, tenantId, campaignRows.map((c) => c.id));
  const campaignQueueView = (c: ApprovalCampaign) => {
    const bound = boundByCampaign.get(c.id) ?? null;
    const view = campaignStatusPresentation(c.status, bound);
    return {
      status: view.status,
      badgeLabel: view.label,
      note: bound != null && !bound.matches ? "Previous approval no longer applies" : undefined,
    };
  };

  // The same definition of "awaiting approval" the dashboard uses (lib/metrics),
  // so the number a person clicks through from there is the number they land on.
  const { metrics: m } = await loadMetrics(sb, tenantId);
  const awaitingTotal = m.approvals_pending_total.value;
  const awaitingProposals = m.proposals_awaiting_approval.value;
  const awaitingEmails = m.emails_awaiting_approval.value;

  const typeFilter = searchParams.type ?? "all";
  const statusFilter = searchParams.status ?? "";

  const showProposals = typeFilter === "all" || typeFilter === "proposals";
  const showCampaigns = typeFilter === "all" || typeFilter === "campaigns";
  const showEmails = typeFilter === "all" || typeFilter === "emails";

  const activeQueryErrors = [
    showProposals ? proposalsResult.error?.message ?? proposalsCountResult.error?.message : null,
    showCampaigns ? campaignsResult.error?.message ?? campaignsCountResult.error?.message : null,
    showEmails ? emailsResult.error?.message ?? emailsCountResult.error?.message : null,
  ].filter((message): message is string => Boolean(message));
  const queueLoadError = activeQueryErrors[0] ?? null;

  const filteredProposals = (proposals as unknown as ApprovalProposal[] ?? []).filter(
    (p) => (!statusFilter || p.status === statusFilter)
  );
  const filteredCampaigns = (campaigns as unknown as ApprovalCampaign[] ?? []).filter(
    (c) => (!statusFilter || c.status === statusFilter)
  );
  const filteredEmails = (emails as unknown as ApprovalEmail[] ?? []).filter(
    (e) => (!statusFilter || e.status === statusFilter)
  );

  // Real counts only apply when no single-status narrowing is active (the
  // real-count queries above don't take statusFilter into account) — with a
  // specific status selected, the capped fetch is realistically going to
  // contain every matching row anyway, so the filtered-array length stays
  // accurate for that narrower case.
  const proposalCount = !statusFilter ? (totalProposalsReal ?? filteredProposals.length) : filteredProposals.length;
  const campaignCount = !statusFilter ? (totalCampaignsReal ?? filteredCampaigns.length) : filteredCampaigns.length;
  const emailCount = !statusFilter ? (totalEmailsReal ?? filteredEmails.length) : filteredEmails.length;

  const totalCount =
    (showProposals ? proposalCount : 0) +
    (showCampaigns ? campaignCount : 0) +
    (showEmails ? emailCount : 0);

  // Build card items for the tinder-style view
  const cardItems: ApprovalItem[] = [];

  if (showProposals) {
    for (const p of filteredProposals) {
      cardItems.push({
        id: p.id,
        type: "proposal",
        title: p.title,
        company: p.companies?.company_name ?? "—",
        status: p.status,
        preview: p.content_md ? truncate(p.content_md.replace(/^#.*\n/gm, "").trim(), 200) : undefined,
        editUrl: `/proposals/${p.id}/edit`,
        note: p.status_reason === APPROVAL_EXPIRED_REASON ? "Previous approval no longer applies" : undefined,
        contactEmail: p.companies?.contact_email ?? null,
      });
    }
  }

  if (showCampaigns) {
    for (const c of filteredCampaigns) {
      const view = campaignQueueView(c);
      cardItems.push({
        id: c.id,
        type: "campaign",
        title: c.title,
        company: c.companies?.company_name ?? "—",
        status: view.status,
        badgeLabel: view.badgeLabel,
        editUrl: `/campaigns/${c.id}`,
        note: view.note,
      });
    }
  }

  if (showEmails) {
    for (const e of filteredEmails) {
      const plainText = e.body_html
        ? e.body_html.replace(/<[^>]+>/g, "").trim()
        : undefined;
      cardItems.push({
        id: e.id,
        type: "email",
        title: e.subject ?? "Sem assunto",
        company: e.proposals?.companies?.company_name ?? "—",
        status: e.status,
        preview: plainText ? truncate(plainText, 200) : undefined,
        editUrl: `/emails/${e.id}`,
      });
    }
  }

  const listContent = queueLoadError ? (
    <EmptyState
      role="alert"
      title="Couldn't load the approval queue"
      description={queueLoadError}
      action={<Link href="/approvals" className="text-sm font-medium underline">Try again</Link>}
    />
  ) : totalCount === 0 ? (
    <EmptyState
      title={typeFilter === "campaigns" ? "No campaigns waiting" : "Nothing waiting for review"}
      description={
        typeFilter === "campaigns"
          ? "Campaigns in draft or selected status will appear here."
          : "Proposals, campaigns, and emails in draft or under_review status will appear here."
      }
    />
  ) : (
    <div className="space-y-6">
      {/* Proposals */}
      {showProposals && filteredProposals.length > 0 && (
        <section>
          <div className="flex items-center gap-2 mb-2">
            <FileText className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Proposals ({proposalCount})
            </h2>
            {proposalCount > filteredProposals.length && (
              <span className="text-xs text-muted-foreground">showing most recent {filteredProposals.length}</span>
            )}
          </div>
          <div className="space-y-2">
            {filteredProposals.map((p) => (
              <Link
                key={p.id}
                href={`/proposals/${p.id}`}
                className="flex items-center justify-between rounded-lg border bg-card p-4 hover:bg-accent transition-colors"
              >
                <div>
                  <div className="font-medium text-sm">{truncate(p.title, 90)}</div>
                  <div className="text-xs text-muted-foreground">
                    {p.companies?.company_name ?? "—"} · v{p.version} · {formatDate(p.updated_at)}
                  </div>
                  {p.status_reason === APPROVAL_EXPIRED_REASON && (
                    <p className="text-xs text-amber-700 dark:text-amber-300">Previous approval no longer applies</p>
                  )}
                </div>
                <StatusBadge status={p.status} />
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Campaigns */}
      {showCampaigns && filteredCampaigns.length > 0 && (
        <section>
          <div className="flex items-center gap-2 mb-2">
            <Zap className="h-4 w-4 text-amber-500" />
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Campaigns ({campaignCount})
            </h2>
            {campaignCount > filteredCampaigns.length && (
              <span className="text-xs text-muted-foreground">showing most recent {filteredCampaigns.length}</span>
            )}
          </div>
          {typeFilter === "campaigns" ? (
            <CampaignBulkList
              campaigns={filteredCampaigns.map((c) => {
                const view = campaignQueueView(c);
                return {
                  id: c.id,
                  title: c.title,
                  status: view.status,
                  badgeLabel: view.badgeLabel,
                  note: view.note,
                  createdAt: c.created_at,
                  companyName: c.companies?.company_name ?? "—",
                };
              })}
            />
          ) : (
            <div className="space-y-2">
              {filteredCampaigns.map((c) => {
                const view = campaignQueueView(c);
                return (
                <Link
                  key={c.id}
                  href={`/campaigns/${c.id}`}
                  className="flex items-center justify-between rounded-lg border bg-card p-4 hover:bg-accent transition-colors"
                >
                  <div>
                    <div className="font-medium text-sm">{truncate(c.title, 90)}</div>
                    <div className="text-xs text-muted-foreground">
                      {c.companies?.company_name ?? "—"} · {formatDate(c.created_at)}
                    </div>
                    {view.note && (
                      <p className="text-xs text-amber-700 dark:text-amber-300">{view.note}</p>
                    )}
                  </div>
                  <StatusBadge status={view.status} label={view.badgeLabel} />
                </Link>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Emails */}
      {showEmails && filteredEmails.length > 0 && (
        <section>
          <div className="flex items-center gap-2 mb-2">
            <Mail className="h-4 w-4 text-blue-500" />
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Emails ({emailCount})
            </h2>
            {emailCount > filteredEmails.length && (
              <span className="text-xs text-muted-foreground">showing most recent {filteredEmails.length}</span>
            )}
          </div>
          <div className="space-y-2">
            {filteredEmails.map((e) => (
              <Link
                key={e.id}
                href={`/emails/${e.id}`}
                className="flex items-center justify-between rounded-lg border bg-card p-4 hover:bg-accent transition-colors"
              >
                <div>
                  <div className="font-medium text-sm">{truncate(e.subject ?? "No subject", 90)}</div>
                  <div className="text-xs text-muted-foreground">
                    {e.proposals?.companies?.company_name ?? "—"} · {formatDate(e.created_at)}
                  </div>
                </div>
                <StatusBadge status={e.status} />
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );

  return (
    <>
      <PageHeader
        title="Approval queue"
        description="Proposals, campaigns, and emails awaiting review."
      />

      <div className="mb-4">
        <HumanInTheLoopBadge />
      </div>

      {/* Filter bar */}
      <form method="GET" className="bg-card border rounded-lg p-3 mb-4 flex flex-wrap gap-2 items-center">
        <Filter className="h-3.5 w-3.5 text-muted-foreground" />
        <select
          name="type"
          defaultValue={typeFilter}
          className="rounded-md border bg-background px-2 py-1.5 text-sm outline-none"
        >
          <option value="all">All types</option>
          <option value="proposals">Proposals only</option>
          <option value="campaigns">Campaigns only</option>
          <option value="emails">Emails only</option>
        </select>
        <select
          name="status"
          defaultValue={statusFilter}
          className="rounded-md border bg-background px-2 py-1.5 text-sm outline-none"
        >
          <option value="">All statuses</option>
          <option value="draft">draft</option>
          <option value="under_review">under review</option>
          <option value="revision_requested">revision requested</option>
          <option value="approved">approved</option>
          <option value="pending_approval">pending approval</option>
        </select>
        <button
          type="submit"
          className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
        >
          Apply
        </button>
        {(typeFilter !== "all" || statusFilter) && (
          <a href="/approvals" className="rounded-md border px-3 py-1.5 text-xs hover:bg-accent">
            Clear
          </a>
        )}
        <span className="ml-auto text-xs text-muted-foreground">{totalCount} item{totalCount !== 1 ? "s" : ""}</span>
      </form>

      {!queueLoadError && awaitingTotal !== null && (
        <p className="text-sm text-muted-foreground mb-4" data-testid="approvals-awaiting-summary">
          <span className="font-semibold text-foreground">{awaitingTotal} awaiting approval</span>
          {awaitingProposals !== null && awaitingEmails !== null && ` (${awaitingProposals} proposals under review, ${awaitingEmails} emails pending approval)`}.
          {" "}The queue below also includes drafts and items that are already approved.
        </p>
      )}

      {queueLoadError ? (
        listContent
      ) : (
        <ApprovalsViewToggle
          items={cardItems}
          listView={listContent}
          campaignBulkHint={typeFilter === "campaigns"}
          totals={statusFilter ? undefined : { proposal: totalProposalsReal, campaign: totalCampaignsReal, email: totalEmailsReal }}
        />
      )}
    </>
  );
}
