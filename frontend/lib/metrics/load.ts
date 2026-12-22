import {
  DEFINITIONS, LIVE_STATUSES, OPEN_PIPELINE_STATUSES, PROPOSAL_STAGES, contractedValue, percent, pipelineRange,
  type MetricId, type MetricUnit, type MetricValue, type MetricsSnapshot,
} from "./definitions";
import { loadOpportunities } from "../opportunities/store";
import { loadSummary } from "../finance/store";
import { loadCompanyStatuses } from "../company-status/store";
import { DELIVERED_EMAIL_STATUSES } from "../emails/status";

type Sb = any;

/**
 * Emails Amazon SES accepted, counted by when they were sent rather than by their current status, so an email
 * that was later opened or replied to stays counted. A permanent bounce never reached the recipient and is left out.
 */
export function sesSentEmailsQuery(sb: Sb, tenantId: string) {
  return sb
    .from("emails")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .not("metadata->>provider_message_id", "is", null)
    .not("sent_at", "is", null)
    .neq("status", "bounced");
}

/** Legacy / CRM mark-sent without SES (no provider_message_id). Older rows may lack sent_at, so this stays status-based. */
export function crmOnlyMarkedEmailsQuery(sb: Sb, tenantId: string) {
  return sb
    .from("emails")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .in("status", [...DELIVERED_EMAIL_STATUSES])
    .is("metadata->>provider_message_id", null);
}

function metric(id: MetricId, unit: MetricUnit, value: number | null, more: Partial<MetricValue> = {}): MetricValue {
  const d = DEFINITIONS[id];
  return { id, label: d.label, unit, value, definition: d.definition, source: d.source, href: d.href, caveats: [], ...more };
}

async function count(q: PromiseLike<{ count: number | null; error: { message: string } | null }>): Promise<{ n: number | null; error?: string }> {
  const r = await q;
  return r.error ? { n: null, error: r.error.message } : { n: r.count ?? 0 };
}

/** Counts a failed query as "not computable", never as zero. */
function counted(id: MetricId, c: { n: number | null; error?: string }, more: Partial<MetricValue> = {}) {
  return metric(id, "count", c.n, c.error ? { ...more, caveats: [...(more.caveats ?? []), `Could not be computed: ${c.error}`] } : more);
}

export async function loadMetrics(sb: Sb, tenantId: string): Promise<MetricsSnapshot> {
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const sent = () => sesSentEmailsQuery(sb, tenantId);
  const crmOnlyMarked = () => crmOnlyMarkedEmailsQuery(sb, tenantId);

  const [proposalsRes, contractsRes, awaitingEmails, markedSent, sentThisMonth, crmOnlySent, opened, clicked, packagesRes] = await Promise.all([
    sb.from("proposals").select("id, status").eq("tenant_id", tenantId),
    sb.from("contracts").select("id, proposal_id, status, total_value_brl").eq("tenant_id", tenantId),
    count(sb.from("emails").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId).eq("status", "pending_approval")),
    count(sent()),
    count(sent().gte("sent_at", monthStart.toISOString())),
    count(crmOnlyMarked()),
    count(sent().not("opened_at", "is", null)),
    count(sent().not("clicked_at", "is", null)),
    sb.from("proposal_packages").select("proposal_id, price_brl, proposals!inner(status)").eq("tenant_id", tenantId).in("proposals.status", OPEN_PIPELINE_STATUSES),
  ]);

  const out: Record<string, MetricValue> = {};
  const add = (m: MetricValue) => { out[m.id] = m; };

  // ── Proposals, tallied from one read so every stage count comes from the same moment
  const proposalRows = (proposalsRes.error ? null : proposalsRes.data ?? []) as Array<{ id: string; status: string }> | null;
  const tally = (statuses: readonly string[]) => (proposalRows ? proposalRows.filter((p) => statuses.includes(p.status)).length : null);
  const proposalsError = proposalsRes.error ? [`Could not be computed: ${proposalsRes.error.message}`] : [];
  const stage = (id: MetricId, statuses: readonly string[]) => add(metric(id, "count", tally(statuses), { caveats: proposalsError }));

  stage("proposals_live", LIVE_STATUSES);
  stage("proposals_awaiting_approval", PROPOSAL_STAGES.awaiting_approval);
  stage("proposals_sent_back", PROPOSAL_STAGES.sent_back);
  stage("proposals_approved", PROPOSAL_STAGES.approved);
  stage("proposals_won", PROPOSAL_STAGES.won);
  stage("proposals_lost", PROPOSAL_STAGES.lost);
  stage("proposals_open_pipeline", OPEN_PIPELINE_STATUSES);

  // ── Approvals: everything an approver has to decide on right now
  add(counted("emails_awaiting_approval", awaitingEmails));
  const awaitingProposals = out.proposals_awaiting_approval.value;
  add(metric("approvals_pending_total", "count", awaitingProposals !== null && awaitingEmails.n !== null ? awaitingProposals + awaitingEmails.n : null, {
    extra: { proposals: awaitingProposals ?? 0, emails: awaitingEmails.n ?? 0 },
  }));

  // ── Contracts
  const contractRows = (contractsRes.error ? null : contractsRes.data ?? []) as Array<{ id: string; proposal_id: string | null; status: string; total_value_brl: number | null }> | null;
  const contractsError = contractsRes.error ? [`Could not be computed: ${contractsRes.error.message}`] : [];
  const active = contractRows?.filter((c) => c.status === "active") ?? [];
  const wonIds = proposalRows ? proposalRows.filter((p) => (PROPOSAL_STAGES.won as readonly string[]).includes(p.status)).map((p) => p.id) : [];
  const withRecord = new Set((contractRows ?? []).map((c) => c.proposal_id).filter(Boolean));
  const wonWithoutContract = proposalRows && contractRows ? wonIds.filter((id) => !withRecord.has(id)).length : null;

  const wonCount = out.proposals_won.value;
  add(metric("contracts_active", "count", contractRows ? active.length : null, {
    caveats: [...contractsError, ...(wonCount !== null && contractRows && wonCount !== active.length ? [`${wonCount} proposals are marked in contract, but there are ${active.length} active contract records.`] : [])],
  }));
  add(metric("proposals_won_without_contract", "count", wonWithoutContract));

  const value = contractedValue(active);
  add(metric("contracted_value_brl", "brl", contractRows ? value.total : null, {
    extra: { contracts: value.contracts, with_value: value.withValue, without_value: value.withoutValue },
    caveats: [...contractsError, ...(value.withoutValue > 0 ? [`${value.withoutValue} of ${value.contracts} active contracts have no value recorded.`] : []), "A contract's value can include barter goods as well as money; for money alone see cash recognised."],
  }));

  // ── Delivery status of accounts with commitments
  const accounts = await loadCompanyStatuses(sb, tenantId);
  if (accounts.ok) {
    const by: Record<string, number> = { promised: 0, scheduled: 0, delivered: 0, evidence_accepted: 0 };
    for (const a of accounts.value) if (a.delivery_status in by) by[a.delivery_status]++;
    const inDelivery = accounts.value.filter((a) => a.delivery_status !== "no_commitments");
    add(metric("accounts_in_delivery", "count", inDelivery.length, { extra: by }));
    const risky = inDelivery.filter((a) => a.at_risk);
    add(metric("accounts_at_risk", "count", risky.length, { extra: { high: risky.filter((a) => a.risks.some((r) => r.severity === "high")).length, medium_or_low_only: risky.filter((a) => !a.risks.some((r) => r.severity === "high")).length } }));
  } else {
    add(metric("accounts_in_delivery", "count", null, { caveats: [`Could not be computed: ${accounts.error}`] }));
    add(metric("accounts_at_risk", "count", null, { caveats: [`Could not be computed: ${accounts.error}`] }));
  }

  // ── Cash, barter and savings: three separate measures, never summed
  const fin = await loadSummary(sb, tenantId);
  if (fin.ok) {
    const f = fin.value;
    const rule = `Cash is recognised at the "${f.settings.recognition_stage}" stage${f.settings_are_default ? " (default: no person has set the rule yet)" : ""}.`;
    add(metric("cash_recognized_brl", "brl", f.cash.recognized, { extra: { proposed: f.cash.proposed, contracted: f.cash.committed, invoiced: f.cash.invoiced + f.cash.settled, settled: f.cash.settled }, caveats: [rule, ...(f.gaps.active_contracts_without_lines.length > 0 ? [`${f.gaps.active_contracts_without_lines.length} active contracts have no value lines, so their money is not counted.`] : [])] }));
    add(metric("barter_proposed_brl", "brl", f.barter.proposed, { extra: { contracted: f.barter.committed, received: f.barter.settled }, caveats: [`Valued at the ${f.settings.barter_valuation_basis.replace(/_/g, " ")}.`, ...(f.barter.unvalued_lines.length > 0 ? [`${f.barter.unvalued_lines.length} barter lines have no value on that basis and are left out.`] : [])] }));
    add(metric("savings_realized_brl", "brl", f.savings.realized, { extra: { pending: f.savings.pending, lines: f.savings.lines_realized }, caveats: f.savings.unvalued_lines.length > 0 ? [`${f.savings.unvalued_lines.length} received barter lines have no club reference value, so no saving is counted for them.`] : [] }));
  } else {
    const why = [fin.status === 503 ? "Not set up yet (migration 0066)." : `Could not be computed: ${fin.error}`];
    add(metric("cash_recognized_brl", "brl", null, { caveats: why }));
    add(metric("barter_proposed_brl", "brl", null, { caveats: why }));
    add(metric("savings_realized_brl", "brl", null, { caveats: why }));
  }

  // ── Emails: SES-accepted vs CRM-only mark-sent, counted separately
  const sesCaveat = "Counted only when SES accepted the message (provider_message_id present).";
  add(counted("emails_marked_sent", markedSent, { caveats: [sesCaveat] }));
  add(counted("emails_marked_sent_this_month", sentThisMonth, { caveats: [sesCaveat] }));
  add(counted("emails_crm_only_marked_sent", crmOnlySent, {
    caveats: ["Status sent/opened/replied with no provider_message_id — not emailed via SES."],
  }));
  add(counted("emails_opened", opened));
  add(counted("emails_clicked", clicked));
  const openRate = markedSent.n !== null && opened.n !== null ? percent(opened.n, markedSent.n) : null;
  add(metric("email_open_rate", "percent", openRate, { numerator: opened.n ?? 0, denominator: markedSent.n ?? 0 }));

  // ── Opportunities: status derived from each opportunity's proposals, contract and events
  const opps = await loadOpportunities(sb, tenantId);
  const oppNote = opps.ok ? [] : [`Could not be computed: ${opps.error}`];
  const oppRows = opps.ok ? opps.value : null;
  add(metric("opportunities_open", "count", oppRows ? oppRows.filter((o) => o.status === "open").length : null, { caveats: oppNote }));
  add(metric("opportunities_won", "count", oppRows ? oppRows.filter((o) => o.status === "won").length : null, { caveats: oppNote }));
  const parallel = new Map<string, number>();
  for (const o of oppRows ?? []) if (o.status === "open" || o.status === "draft") parallel.set(o.company_id, (parallel.get(o.company_id) ?? 0) + 1);
  add(metric("accounts_with_parallel_opportunities", "count", oppRows ? Array.from(parallel.values()).filter((n) => n >= 2).length : null, { caveats: oppNote }));

  // ── Win rate: decided proposals only
  const won = out.proposals_won.value;
  const lost = out.proposals_lost.value;
  add(metric("win_rate", "percent", won !== null && lost !== null ? percent(won, won + lost) : null, {
    numerator: won ?? 0,
    denominator: (won ?? 0) + (lost ?? 0),
  }));

  // ── Pipeline: package options are alternatives
  const openCount = out.proposals_open_pipeline.value ?? 0;
  if (packagesRes.error) {
    add(metric("pipeline_value_brl", "brl", null, { caveats: [`Could not be computed: ${packagesRes.error.message}`] }));
  } else {
    const range = pipelineRange((packagesRes.data ?? []) as Array<{ proposal_id: string; price_brl: number | null }>, openCount);
    add(metric("pipeline_value_brl", "brl", range.low, {
      extra: { ceiling: range.high, priced_proposals: range.pricedProposals, open_proposals: range.openProposals },
      caveats: [`Priced on ${range.pricedProposals} of ${range.openProposals} open proposals.`],
    }));
  }

  return { generated_at: new Date().toISOString(), metrics: out };
}
