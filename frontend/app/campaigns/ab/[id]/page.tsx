import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/server";
import { resolveTenantId } from "@/lib/tenants/current";
import { PageHeader } from "@/components/shared/page-header";
import { loadTestDetail } from "@/lib/email-ab/store";
import { EmailAbActions } from "@/components/emails/email-ab-actions";

export const dynamic = "force-dynamic";

export default async function CampaignAbDetailPage({ params }: { params: { id: string } }) {
  const tenantId = await resolveTenantId();
  const detail = await loadTestDetail(supabaseAdmin(), tenantId, params.id);
  if (!detail) notFound();

  if (detail.test.kind !== "campaign") {
    redirect(`/emails/ab/${params.id}`);
  }

  return (
    <>
      <PageHeader
        title={detail.test.name}
        description="Campaign A/B — reply rate primary; two separate approvals."
      />
      <p className="mb-4 text-sm">
        <Link href="/campaigns/ab" className="text-primary underline-offset-2 hover:underline">
          ← Campaign A/B tests
        </Link>
      </p>
      <div className="mb-4 rounded-lg border bg-card p-3 text-sm text-muted-foreground">
        Concept A: <span className="text-foreground">{detail.test.campaign_a_label}</span>
        {" · "}
        Concept B: <span className="text-foreground">{detail.test.campaign_b_label}</span>
      </div>
      <EmailAbActions
        detail={{
          test: {
            id: detail.test.id,
            status: detail.test.status,
            winner: detail.test.winner,
            test_approved_at: detail.test.test_approved_at,
            winner_approved_at: detail.test.winner_approved_at,
            subject_a: detail.test.subject_a,
            subject_b: detail.test.subject_b,
          },
          counts: detail.counts,
          metrics: detail.metrics,
          suggestion: detail.suggestion,
        }}
      />
    </>
  );
}
