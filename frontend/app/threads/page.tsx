import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/server";
import { resolveTenantId } from "@/lib/tenants/current";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function ThreadsPage() {
  const sb = supabaseAdmin();
  const tenantId = await resolveTenantId();
  const { data } = await sb
    .from("email_threads")
    .select("id, subject, status, participants, last_message_at, gmail_thread_id")
    .eq("tenant_id", tenantId)
    .order("last_message_at", { ascending: false });

  // Replies are read from the club mailbox into Emails; this page only lists threads from the older Gmail sync.
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { count: recentReplies } = await sb
    .from("emails")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("direction", "inbound")
    .gte("created_at", since);

  return (
    <>
      <PageHeader title="Email threads" description="Threads from the older Gmail sync. New replies from sponsors are read from the club mailbox and listed under Emails." />
      <Link href="/emails" className="mb-4 block rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm hover:bg-primary/10">
        {recentReplies ?? 0} sponsor repl{(recentReplies ?? 0) === 1 ? "y" : "ies"} in the last 30 days. Open Emails to read them.
      </Link>
      {!data || data.length === 0 ? (
        <EmptyState title="No threads yet" description="Threads appear once an outreach email is drafted or sent." />
      ) : (
        <div className="space-y-3">
          {data.map((t) => (
            <Link
              key={t.id}
              href={`/threads/${t.id}`}
              className="block rounded-lg border bg-card p-4 hover:bg-accent transition-colors"
            >
              <div className="font-medium">{t.subject ?? "(no subject)"}</div>
              <div className="text-xs text-muted-foreground">
                {t.participants?.join(", ") ?? "—"} · last activity {formatDate(t.last_message_at)} · status {t.status}
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
