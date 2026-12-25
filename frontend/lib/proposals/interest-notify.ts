import type { sendSystemEmail } from "@/lib/mail/system";
import { logger } from "@/lib/monitoring/logger";

type Sb = any;
type Env = Record<string, string | undefined>;

export const DEFAULT_INTEREST_NOTIFY_EMAIL = "patrocinios@coritiba.com.br";
const DUPLICATE_WINDOW_MS = 10 * 60_000;

export function interestNotifyAddress(env: Env = process.env): string {
  return env.INTEREST_NOTIFY_EMAIL?.trim() || DEFAULT_INTEREST_NOTIFY_EMAIL;
}

export function oneLine(s: string | null | undefined): string {
  return (s ?? "").replace(/[\r\n\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Reply-sync reads the mailbox this goes to, so the subject must never look like a reply ("Re:", "RES:"). */
export function interestSubject(title: string | null | undefined): string {
  return `Novo interesse: ${oneLine(title) || "Proposta"}`.slice(0, 150);
}

export function brazilDateTime(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const v = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${v("day")}/${v("month")}/${v("year")} ${v("hour")}:${v("minute")} (horário de Brasília)`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function escapeAttr(s: string): string {
  return escapeHtml(s).replace(/'/g, "&#39;");
}

/** Phone, email address and message are deliberately not inputs: they stay in the platform. */
export interface InterestEmailInput {
  title: string | null;
  contactName: string;
  company: string | null;
  createdAt: string;
  variant: "A" | "B" | null;
  link: string;
}

export function buildInterestEmail(input: InterestEmailInput): { subject: string; bodyText: string; bodyHtml: string } {
  const fields: Array<[string, string]> = [
    ["Proposta", oneLine(input.title) || "Proposta"],
    ["Contato", oneLine(input.contactName)],
  ];
  const company = oneLine(input.company);
  if (company) fields.push(["Empresa", company]);
  fields.push(["Data", brazilDateTime(input.createdAt)]);
  if (input.variant) fields.push(["Variante", input.variant]);

  const intro = "Um patrocinador enviou o formulário de interesse.";
  const privacy = "Telefone, e-mail e mensagem ficam apenas no sistema.";
  const bodyText = [intro, "", ...fields.map(([k, v]) => `${k}: ${v}`), "", `Ver no sistema: ${input.link}`, "", privacy].join("\n");
  const bodyHtml = [
    `<p>${escapeHtml(intro)}</p>`,
    `<p>${fields.map(([k, v]) => `<strong>${k}:</strong> ${escapeHtml(v)}`).join("<br>")}</p>`,
    `<p><a href="${escapeAttr(input.link)}">Ver no sistema</a></p>`,
    `<p>${escapeHtml(privacy)}</p>`,
  ].join("");
  return { subject: interestSubject(input.title), bodyText, bodyHtml };
}

/** True when the same address already submitted for this proposal in the last 10 minutes. A failed lookup counts as no. */
export async function hasRecentDuplicate(
  sb: Sb,
  a: { tenantId: string; proposalId: string; email: string; excludeId: string; now: Date },
): Promise<boolean> {
  const since = new Date(a.now.getTime() - DUPLICATE_WINDOW_MS).toISOString();
  const { data, error } = await sb
    .from("proposal_interests")
    .select("id")
    .eq("tenant_id", a.tenantId)
    .eq("proposal_id", a.proposalId)
    .eq("contact_email", a.email)
    .neq("id", a.excludeId)
    .gte("created_at", since)
    .limit(1);
  if (error) {
    logger.warn("interest duplicate check failed; notifying anyway", { proposalId: a.proposalId, error: error.message });
    return false;
  }
  return (data ?? []).length > 0;
}

export interface InterestNotifyInput {
  tenantId: string;
  proposalId: string;
  interestId: string;
  email: string;
  contactName: string;
  company: string | null;
  variant: "A" | "B" | null;
  createdAt: string;
  appUrl: string;
}

export type InterestNotifyResult = { sent: true } | { sent: false; reason: "duplicate" | "failed" };

/** Emails the sponsorship mailbox about a stored interest submission. Never throws: the form must not fail because of it. */
export async function notifyInterestSubmitted(
  sb: Sb,
  input: InterestNotifyInput,
  deps: { send?: typeof sendSystemEmail; now?: Date; env?: Env } = {},
): Promise<InterestNotifyResult> {
  try {
    const now = deps.now ?? new Date();
    if (await hasRecentDuplicate(sb, { tenantId: input.tenantId, proposalId: input.proposalId, email: input.email, excludeId: input.interestId, now })) {
      return { sent: false, reason: "duplicate" };
    }
    const { data: proposal } = await sb.from("proposals").select("title").eq("id", input.proposalId).eq("tenant_id", input.tenantId).maybeSingle();
    const email = buildInterestEmail({
      title: (proposal as { title?: string | null } | null)?.title ?? null,
      contactName: input.contactName,
      company: input.company,
      createdAt: input.createdAt,
      variant: input.variant,
      link: `${input.appUrl}/proposals/${input.proposalId}#interest`,
    });
    const send = deps.send ?? (await import("@/lib/mail/system")).sendSystemEmail;
    await send({ tenantId: input.tenantId, to: interestNotifyAddress(deps.env), tag: "interest-notify", ...email });
    return { sent: true };
  } catch (err) {
    logger.warn("interest notification failed", {
      proposalId: input.proposalId,
      interestId: input.interestId,
      error: err instanceof Error ? err.message : String(err),
    });
    return { sent: false, reason: "failed" };
  }
}
