import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/server";
import { resolveTenantId } from "@/lib/tenants/current";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { formatDate } from "@/lib/utils";
import { EmailAbCreateForm } from "@/components/emails/email-ab-create-form";

export const dynamic = "force-dynamic";

export default async function EmailAbListPage() {
  const sb = supabaseAdmin();
  const tenantId = await resolveTenantId();
  const { data, error } = await sb
    .from("email_ab_tests")
    .select("id, name, status, winner, created_at, started_at, kind")
    .eq("tenant_id", tenantId)
    .eq("kind", "email")
    .order("created_at", { ascending: false })
    .limit(100);

  const tests = error ? [] : data ?? [];
  const migrationNeeded = Boolean(error?.message?.includes("email_ab_tests") || error?.code === "42P01");

  return (
    <>
      <PageHeader
        title="Email A/B tests"
        description="Split an audience across two subject/body variants. Pick companies or contacts, or paste a list. Reply rate is primary. Nothing is sent until you approve it."
      />
      <p className="mb-4 text-sm">
        <Link href="/emails" className="text-primary underline-offset-2 hover:underline">
          ← Emails
        </Link>
        {" · "}
        <Link href="/campaigns/ab" className="text-primary underline-offset-2 hover:underline">
          Campaign A/B
        </Link>
      </p>

      {migrationNeeded && (
        <p className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Migration <code>0081_email_ab_tests.sql</code> is not applied yet. Hand that file to Abhishek before creating tests.
        </p>
      )}

      <h2 className="mb-2 text-sm font-semibold">Create</h2>
      <EmailAbCreateForm />

      <h2 className="mb-2 mt-8 text-sm font-semibold">Existing</h2>
      {tests.length === 0 ? (
        <EmptyState
          title="No A/B tests yet"
          description={
            migrationNeeded
              ? "Apply 0081_email_ab_tests.sql, then create a test from companies, contacts or a pasted list."
              : "Create one above from companies, contacts or a pasted list."
          }
        />
      ) : (
        <div className="space-y-2" data-testid="email-ab-list">
          {tests.map((t) => (
            <Link
              key={t.id}
              href={`/emails/ab/${t.id}`}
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
