import { supabaseAdmin } from "@/lib/supabase/server";
import { resolveTenantId } from "@/lib/tenants/current";
import { PageHeader } from "@/components/shared/page-header";
import { ProposalWizard } from "./proposal-wizard";

export const dynamic = "force-dynamic";

export default async function NewProposalPage({
  searchParams,
}: {
  searchParams: { company_id?: string };
}) {
  const sb = supabaseAdmin();
  const tenantId = await resolveTenantId();

  const [{ data: companies }, { data: campaigns }] = await Promise.all([
    sb.from("companies").select("id, company_name, industry, segment, business_type, company_size, website, logo_url, notes, contact_name, contact_email").eq("tenant_id", tenantId).neq("status", "closed").order("company_name"),
    sb.from("campaigns").select("id, title, summary, status, company_id").eq("tenant_id", tenantId).in("status", ["active", "draft"]).order("created_at", { ascending: false }).limit(50),
  ]);

  return (
    <>
      <PageHeader
        title="New Proposal"
        description="Guided proposal builder — step by step"
      />
      <ProposalWizard
        companies={companies ?? []}
        campaigns={campaigns ?? []}
        preselectedCompanyId={searchParams.company_id ?? ""}
      />
    </>
  );
}
