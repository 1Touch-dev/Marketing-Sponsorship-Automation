import { notFound } from "next/navigation";
import { blockText } from "@/lib/proposals/block-text";
import { supabaseAdmin } from "@/lib/supabase/server";
import { resolveTenantId } from "@/lib/tenants/current";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { ArrowLeft, Eye } from "lucide-react";
import { ProposalBlockEditor } from "./proposal-block-editor";

export const dynamic = "force-dynamic";

export default async function ProposalBlocksPage({ params }: { params: { id: string } }) {
  const sb = supabaseAdmin();
  const tenantId = await resolveTenantId();
  const { data: proposal } = await sb.from("proposals")
    .select("*, companies(company_name, industry, logo_url), campaigns(title)")
    .eq("id", params.id)
    .eq("tenant_id", tenantId)
    .maybeSingle();

  if (!proposal) return notFound();

  const content = (proposal.content ?? {}) as Record<string, unknown>;

  const pick = (c: Record<string, unknown>, ...keys: string[]) => {
    const found = keys.find((k) => c[k] !== undefined && c[k] !== null && c[k] !== "");
    return blockText(found ? c[found] : "");
  };
  // sections stored as a list or object are shown as text; saving them back is left to sections the person edits
  const isStructured = (...keys: string[]) => { const k = keys.find((x) => content[x] !== undefined && content[x] !== null && content[x] !== ""); return !!k && typeof content[k] !== "string"; };

  const SOURCE_KEYS: Record<string, string[]> = {
    executive_summary: ["executive_summary", "summary"], company_intelligence: ["company_intelligence", "analysis"],
    sponsorship_strategy: ["sponsorship_strategy", "strategy"], activation_plan: ["activation_plan", "activations"],
    deliverables: ["deliverables"], pricing_table: ["pricing_table", "pricing"], about_coritiba: ["about_coritiba"], next_steps: ["next_steps", "cta"],
  };
  // Build initial sections from proposal content
  const builtInSections = [
    { id: "executive_summary", title: "Executive Summary", icon: "📋", content: pick(content, "executive_summary", "summary") },
    { id: "company_intelligence", title: "Company Intelligence", icon: "🧠", content: pick(content, "company_intelligence", "analysis") },
    { id: "sponsorship_strategy", title: "Sponsorship Strategy", icon: "🎯", content: pick(content, "sponsorship_strategy", "strategy") },
    { id: "activation_plan", title: "Activation Plan", icon: "⚡", content: pick(content, "activation_plan", "activations") },
    { id: "deliverables", title: "Deliverables & Benefits", icon: "📦", content: pick(content, "deliverables") },
    { id: "pricing_table", title: "Pricing & Investment", icon: "💰", content: pick(content, "pricing_table", "pricing") },
    { id: "about_coritiba", title: "About Coritiba FC", icon: "🏆", content: pick(content, "about_coritiba") },
    { id: "next_steps", title: "Next Steps & CTA", icon: "🚀", content: pick(content, "next_steps", "cta") },
  ].filter(s => s.content).map(s => ({ ...s, structured: isStructured(...SOURCE_KEYS[s.id]) }));

  const company = proposal.companies as Record<string, string> | null;

  return (
    <>
      <PageHeader
        title="Block Editor"
        description={`Modular editing — ${company?.company_name ?? "Proposal"}`}
        actions={
          <div className="flex gap-2">
            <Button variant="outline" size="sm" asChild className="gap-1.5">
              <Link href={`/proposals/${params.id}`}><ArrowLeft className="h-3.5 w-3.5" /> Back</Link>
            </Button>
            <Button variant="outline" size="sm" asChild className="gap-1.5">
              <Link href={`/proposals/${params.id}/view`} target="_blank"><Eye className="h-3.5 w-3.5" /> Preview</Link>
            </Button>
          </div>
        }
      />
      <ProposalBlockEditor
        proposalId={params.id}
        initialSections={builtInSections}
        companyName={company?.company_name ?? ""}
        industry={company?.industry ?? ""}
        campaignTitle={(proposal.campaigns as Record<string,string> | null)?.title ?? ""}
        proposalTitle={proposal.title ?? ""}
      />
    </>
  );
}
