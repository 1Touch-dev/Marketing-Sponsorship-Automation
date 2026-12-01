import type { AbVariant } from "./assign";

export type VariantMetrics = {
  variant: AbVariant;
  sent: number;
  opened: number;
  clicked: number;
  replied: number;
  bounced: number;
  failed: number;
  skipped: number;
  unsubscribed: number;
  complained: number;
  reply_rate: number | null;
  click_rate: number | null;
  open_rate: number | null; // indicative only
  reply_display: string;
  click_display: string;
  open_display: string;
  has_tracked_links: boolean;
};

export type AbMetricsSummary = {
  A: VariantMetrics;
  B: VariantMetrics;
  reply_sync_ran: boolean;
  primary_metric: "reply_rate";
};

export type EmailMetricRow = {
  ab_variant: string | null;
  status: string | null;
  sent_at: string | null;
  opened_at: string | null;
  clicked_at: string | null;
  replied_at: string | null;
  body_html?: string | null;
  body_text?: string | null;
};

export type AssignmentMetricRow = {
  variant: string | null;
  wave: string;
  status: string;
  skip_reason?: string | null;
  email: string;
};

function rate(num: number, den: number): number | null {
  if (den <= 0) return null;
  return Math.round((num / den) * 1000) / 1000;
}

function pctLabel(r: number | null): string {
  if (r === null) return "—";
  return `${Math.round(r * 1000) / 10}%`;
}

/** Body has a tracked click wrapper or a normal http(s) link we would wrap. */
export function bodyHasLinks(bodyHtml: string | null | undefined, bodyText: string | null | undefined): boolean {
  const html = bodyHtml ?? "";
  const text = bodyText ?? "";
  if (/\/api\/emails\/[^/]+\/click/i.test(html)) return true;
  if (/https?:\/\//i.test(html) || /https?:\/\//i.test(text)) return true;
  if (/href\s*=/i.test(html)) return true;
  return false;
}

export function emptyVariant(variant: AbVariant, hasLinks: boolean): VariantMetrics {
  return {
    variant,
    sent: 0,
    opened: 0,
    clicked: 0,
    replied: 0,
    bounced: 0,
    failed: 0,
    skipped: 0,
    unsubscribed: 0,
    complained: 0,
    reply_rate: null,
    click_rate: null,
    open_rate: null,
    reply_display: "—",
    click_display: hasLinks ? "—" : "no links",
    open_display: "—",
    has_tracked_links: hasLinks,
  };
}

/**
 * Aggregate per-variant metrics for the results UI.
 * reply_sync_ran=false → reply_display = "sync not run yet" instead of 0%.
 * no links → click_display = "no links".
 */
export function computeAbMetrics(opts: {
  emails: EmailMetricRow[];
  assignments: AssignmentMetricRow[];
  unsubEmailsByVariant?: Partial<Record<AbVariant, Set<string> | string[]>>;
  complaintEmailsByVariant?: Partial<Record<AbVariant, Set<string> | string[]>>;
  replySyncRan: boolean;
  subjectBodyByVariant?: Partial<Record<AbVariant, { body_html?: string | null; body_text?: string | null }>>;
}): AbMetricsSummary {
  const linksA = opts.subjectBodyByVariant?.A
    ? bodyHasLinks(opts.subjectBodyByVariant.A.body_html, opts.subjectBodyByVariant.A.body_text)
    : opts.emails.some((e) => e.ab_variant === "A" && bodyHasLinks(e.body_html, e.body_text));
  const linksB = opts.subjectBodyByVariant?.B
    ? bodyHasLinks(opts.subjectBodyByVariant.B.body_html, opts.subjectBodyByVariant.B.body_text)
    : opts.emails.some((e) => e.ab_variant === "B" && bodyHasLinks(e.body_html, e.body_text));

  const A = emptyVariant("A", linksA);
  const B = emptyVariant("B", linksB);
  const byV = { A, B } as const;

  for (const a of opts.assignments) {
    if (a.variant !== "A" && a.variant !== "B") continue;
    const m = byV[a.variant];
    if (a.status === "skipped") m.skipped += 1;
    if (a.status === "failed") m.failed += 1;
  }

  for (const e of opts.emails) {
    if (e.ab_variant !== "A" && e.ab_variant !== "B") continue;
    const m = byV[e.ab_variant];
    if (e.sent_at || e.status === "sent" || e.status === "opened" || e.status === "replied") {
      m.sent += 1;
    }
    if (e.opened_at || e.status === "opened") m.opened += 1;
    if (e.clicked_at) m.clicked += 1;
    if (e.replied_at || e.status === "replied") m.replied += 1;
    if (e.status === "bounced") m.bounced += 1;
    if (e.status === "failed") m.failed += 1;
  }

  for (const v of ["A", "B"] as const) {
    const set = opts.unsubEmailsByVariant?.[v];
    if (set) byV[v].unsubscribed = Array.isArray(set) ? set.length : set.size;
    const complaints = opts.complaintEmailsByVariant?.[v];
    if (complaints) byV[v].complained = Array.isArray(complaints) ? complaints.length : complaints.size;
  }

  for (const v of ["A", "B"] as const) {
    const m = byV[v];
    m.reply_rate = rate(m.replied, m.sent);
    m.click_rate = rate(m.clicked, m.sent);
    m.open_rate = rate(m.opened, m.sent);

    if (!opts.replySyncRan) {
      m.reply_display = "sync not run yet";
    } else if (m.sent === 0) {
      m.reply_display = "—";
    } else {
      m.reply_display = pctLabel(m.reply_rate);
    }

    if (!m.has_tracked_links) {
      m.click_display = "no links";
    } else if (m.sent === 0) {
      m.click_display = "—";
    } else {
      m.click_display = pctLabel(m.click_rate);
    }

    m.open_display = m.sent === 0 ? "—" : `${pctLabel(m.open_rate)} (indicative)`;
  }

  return { A, B, reply_sync_ran: opts.replySyncRan, primary_metric: "reply_rate" };
}
