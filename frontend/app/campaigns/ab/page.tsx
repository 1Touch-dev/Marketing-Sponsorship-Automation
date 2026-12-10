import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/server";
import { resolveTenantId } from "@/lib/tenants/current";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { formatDate } from "@/lib/utils";
import {
  CampaignAbCreateForm,
  type CampaignOption,
} from "@/components/campaigns/campaign-ab-create-form";

export const dynamic = "force-dynamic";

type CampaignRow = {
  id: string;
  title: string;
  summary: string | null;
  cta: string | null;
  description: string | null;
  created_at: string | null;
  status: string | null;
  companies: { company_name: string } | { company_name: string }[] | null;
};

function companyNameFromJoin(
  companies: CampaignRow["companies"],
): string | null {
  if (!companies) return null;
  if (Array.isArray(companies)) return companies[0]?.company_name ?? null;
  return companies.company_name ?? null;
}

export default async function CampaignAbListPage() {
  const sb = supabaseAdmin();
  const tenantId = await resolveTenantId();

  const [{ data: tests, error }, { data: campaigns }] = await Promise.all([
    sb
      .from("email_ab_tests")
      .select("id, name, status, winner, kind, campaign_a_id, campaign_b_id, created_at")
      .eq("tenant_id", tenantId)
      .eq("kind", "campaign")
      .order("created_at", { ascending: false })
      .limit(100),
    sb
      .from("campaigns")
      .select("id, title, summary, cta, description, created_at, status, companies(company_name)")
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(200),
  ]);

  const list = error ? [] : tests ?? [];
  const options: CampaignOption[] = ((campaigns ?? []) as CampaignRow[]).map((c) => ({
    id: c.id,
    title: c.title,
    summary: c.summary,
    cta: c.cta,
    description: c.description,
    created_at: c.created_at,
    status: c.status,
    company_name: companyNameFromJoin(c.companies),
  }));

  return (
    <>
      <PageHeader
        title="Campaign A/B tests"
        description="Compare two campaign concepts on one list. Same send gates and reply-primary results as Email A/B."
      />
      <p className="mb-4 text-sm">
        <Link href="/campaigns" className="text-primary underline-offset-2 hover:underline">
          ← Campaigns
        </Link>
      </p>

      <h2 className="mb-2 text-sm font-semibold">Create</h2>
      {options.length < 2 ? (
        <p className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Need at least two campaigns. Create or Duplicate a campaign first, then return here.
        </p>
      ) : (
        <CampaignAbCreateForm campaigns={options} />
      )}

      <h2 className="mb-2 mt-8 text-sm font-semibold">Existing</h2>
      {list.length === 0 ? (
        <EmptyState
          title="No campaign A/B tests yet"
          description="Pick two campaigns, choose companies, contacts or a pasted list, and create a test above."
        />
      ) : (
        <div className="space-y-2" data-testid="campaign-ab-list">
          {list.map((t) => (
            <Link
              key={t.id}
              href={`/campaigns/ab/${t.id}`}
              className="flex items-center justify-between rounded-lg border bg-card p-4 hover:bg-accent"
            >
              <div>
                <div className="font-medium">{t.name}</div>
                <div className="text-xs text-muted-foreground">
                  {t.status}
                  {t.winner ? ` · winner ${t.winner}` : ""} · {formatDate(t.created_at)}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
