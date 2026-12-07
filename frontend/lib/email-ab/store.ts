import { computeAbMetrics, type AbMetricsSummary } from "./metrics";
import { suggestWinner, type WinnerSuggestion } from "./winner";
import { campaignLabel } from "./kind";
import type { AbVariant } from "./assign";

type Sb = any;

export async function loadTestDetail(sb: Sb, tenantId: string, testId: string) {
  const { data: test, error } = await sb
    .from("email_ab_tests")
    .select("*")
    .eq("id", testId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error || !test) return null;

  let campaign_a_title: string | null = null;
  let campaign_b_title: string | null = null;
  const campIds = [test.campaign_a_id, test.campaign_b_id].filter(Boolean) as string[];
  if (campIds.length > 0) {
    const { data: camps } = await sb
      .from("campaigns")
      .select("id, title")
      .eq("tenant_id", tenantId)
      .in("id", campIds);
    const byId = new Map<string, string | null>(
      (camps ?? []).map((c: { id: string; title: string | null }) => [c.id, c.title ?? null]),
    );
    campaign_a_title = test.campaign_a_id
      ? (byId.get(String(test.campaign_a_id)) ?? null)
      : null;
    campaign_b_title = test.campaign_b_id
      ? (byId.get(String(test.campaign_b_id)) ?? null)
      : null;
  }

  const { data: assignments } = await sb
    .from("email_ab_assignments")
    .select("id, email, variant, wave, status, skip_reason, email_id, contact_id, company_id")
    .eq("ab_test_id", testId)
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: true });

  const { data: emails } = await sb
    .from("emails")
    .select("id, ab_variant, status, sent_at, opened_at, clicked_at, replied_at, body_html, body_text, recipient")
    .eq("ab_test_id", testId)
    .eq("tenant_id", tenantId);

  let replySyncRan = false;
  const { data: syncRows, error: syncErr } = await sb
    .from("mail_sync_state")
    .select("delta_link, updated_at")
    .eq("tenant_id", tenantId)
    .limit(5);
  if (!syncErr && Array.isArray(syncRows) && syncRows.some((r: { delta_link?: string | null }) => r.delta_link)) {
    replySyncRan = true;
  } else {
    const since = test.started_at ?? test.created_at;
    const { count } = await sb
      .from("emails")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .eq("status", "received")
      .gte("created_at", since);
    replySyncRan = (count ?? 0) > 0;
  }

  const unsubA = new Set<string>();
  const unsubB = new Set<string>();
  const complaintA = new Set<string>();
  const complaintB = new Set<string>();
  const sentRecipients = (emails ?? []).filter(
    (e: { sent_at?: string | null; recipient?: string; ab_variant?: string | null }) =>
      e.sent_at && (e.ab_variant === "A" || e.ab_variant === "B"),
  );
  if (sentRecipients.length > 0) {
    const addrs = sentRecipients.map((e: { recipient: string }) => String(e.recipient).toLowerCase());
    const { data: supps } = await sb
      .from("contact_suppressions")
      .select("email, reason_code, decision, created_at")
      .eq("tenant_id", tenantId)
      .eq("subject_kind", "email")
      .eq("decision", "suppressed")
      .in("email", addrs)
      .in("reason_code", ["asked_to_stop", "complaint"]);
    const byEmail = new Map(
      (emails ?? []).map((e: { recipient: string; ab_variant: string | null }) => [
        String(e.recipient).toLowerCase(),
        e.ab_variant,
      ]),
    );
    for (const s of (supps ?? []) as Array<{ email: string; reason_code: string }>) {
      const v = byEmail.get(String(s.email).toLowerCase());
      if (s.reason_code === "complaint") {
        if (v === "A") complaintA.add(s.email);
        if (v === "B") complaintB.add(s.email);
      } else if (s.reason_code === "asked_to_stop") {
        if (v === "A") unsubA.add(s.email);
        if (v === "B") unsubB.add(s.email);
      }
    }
  }

  const metrics: AbMetricsSummary = computeAbMetrics({
    emails: emails ?? [],
    assignments: assignments ?? [],
    unsubEmailsByVariant: { A: unsubA, B: unsubB },
    complaintEmailsByVariant: { A: complaintA, B: complaintB },
    replySyncRan,
    subjectBodyByVariant: {
      A: { body_html: test.body_a, body_text: test.body_a },
      B: { body_html: test.body_b, body_text: test.body_b },
    },
  });

  const suggestion: WinnerSuggestion = suggestWinner(metrics);

  const counts = {
    total: (assignments ?? []).length,
    test: (assignments ?? []).filter((a: { wave: string }) => a.wave === "test").length,
    holdout: (assignments ?? []).filter((a: { wave: string }) => a.wave === "holdout").length,
    A: (assignments ?? []).filter((a: { variant: string | null }) => a.variant === "A").length,
    B: (assignments ?? []).filter((a: { variant: string | null }) => a.variant === "B").length,
    queued: (assignments ?? []).filter((a: { status: string }) => a.status === "queued").length,
    test_queued: (assignments ?? []).filter(
      (a: { wave: string; status: string }) => a.wave === "test" && a.status === "queued",
    ).length,
    sent: (assignments ?? []).filter((a: { status: string }) => a.status === "sent").length,
  };

  return {
    test: {
      ...test,
      campaign_a_title,
      campaign_b_title,
      campaign_a_label: campaignLabel(test.campaign_a_id, campaign_a_title),
      campaign_b_label: campaignLabel(test.campaign_b_id, campaign_b_title),
    },
    assignments: assignments ?? [],
    metrics,
    suggestion,
    counts,
  };
}

export function stampHoldoutVariants(
  winner: AbVariant,
): { variant: AbVariant } {
  return { variant: winner };
}
