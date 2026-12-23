import { senderAuthorization } from "@/lib/contacts/store";
import { supabaseAdmin } from "@/lib/supabase/server";
import { invokeClaude } from "@/lib/bedrock/client";
import { validateAiOutput, emailOutputSchema, type EmailOutput } from "@/lib/ai/schemas";
import {
  emailHasUnresolved,
  hasUnresolvedVariables,
} from "@/lib/email/placeholders";
import type { EmailTemplate } from "@/types/database";
import { LGPD_UNSUBSCRIBE_LINK_TEXT, UNSUBSCRIBE_PATH } from "@/lib/mail/footer-text";

export { hasUnresolvedVariables, emailHasUnresolved };

export type EmailTemplateVariables = {
  company_name: string;
  contact_name: string;
  contact_title: string;
  proposal_summary: string;
  proposal_link: string;
  sender_name: string;
  sender_title: string;
};

const VAR_PATTERN = /\{\{\s*([a-z_]+)\s*\}\}/gi;
// Also match Portuguese bracket style: [Nome], [Empresa], [Link], [Valor]
const BRACKET_VAR_PATTERN = /\[(Nome|Empresa|Valor|Link|Contato|Gerente)\]/gi;
const BRACKET_VAR_MAP: Record<string, keyof EmailTemplateVariables> = {
  nome: "contact_name",
  empresa: "company_name",
  link: "proposal_link",
  valor: "proposal_summary",
  contato: "contact_name",
  gerente: "sender_name",
};

/** Stands in for an empty proposal link, so the cleanup only touches the spot where the link was. */
const LINK_MARK = "\uE000proposal-link\uE000";
const MARK = "\\uE000proposal-link\\uE000";
/** A short label with no sentence punctuation, ending in ":" ("Confira a proposta:"). */
const LABEL = "[^<>\\n:.!?\\uE000]{1,100}:";

const EMPTY_LINK_CLEANUP: Array<[RegExp, string]> = [
  // Anchors pointing at the missing link (or at nothing) become the marker.
  [new RegExp(`<a\\b[^>]*\\bhref=(["'])\\s*(?:${MARK})?\\s*\\1[^>]*>[\\s\\S]*?<\\/a>`, "gi"), LINK_MARK],
  [new RegExp(`${MARK}(?:[ \\t]*${MARK})+`, "g"), LINK_MARK],
  // HTML: label paragraph right before a link-only paragraph; a paragraph that is only label + link; "Sentence. Label: link".
  [new RegExp(`<p\\b[^>]*>\\s*${LABEL}\\s*<\\/p>\\s*<p\\b[^>]*>\\s*${MARK}\\s*<\\/p>`, "gi"), ""],
  [new RegExp(`<p\\b[^>]*>\\s*(?:${LABEL})?\\s*${MARK}\\s*<\\/p>`, "gi"), ""],
  [new RegExp(`([.!?])\\s+(?:${LABEL})?\\s*${MARK}\\s*(?=<\\/p>)`, "gi"), "$1"],
  // Text: the same three shapes, line by line.
  [new RegExp(`(?:^|\\n)[ \\t]*${LABEL}[ \\t]*\\r?\\n[ \\t]*${MARK}[ \\t]*(?=\\r?\\n|$)`, "g"), ""],
  [new RegExp(`(?:^|\\n)[ \\t]*(?:${LABEL})?[ \\t]*${MARK}[ \\t]*(?=\\r?\\n|$)`, "g"), ""],
  [new RegExp(`([.!?])[ \\t]+(?:${LABEL})?[ \\t]*${MARK}[ \\t]*(?=\\r?\\n|$)`, "g"), "$1"],
  [new RegExp(`[ \\t]*${MARK}`, "g"), ""],
];

export function replaceTemplateVariables(
  text: string,
  vars: EmailTemplateVariables
): string {
  const hasLink = Boolean(vars.proposal_link.trim());
  const link = hasLink ? vars.proposal_link : LINK_MARK;
  const map: Record<string, string> = {
    company_name: vars.company_name,
    contact_name: vars.contact_name,
    nome_contato: vars.contact_name,
    contact_title: vars.contact_title,
    proposal_summary: vars.proposal_summary,
    proposal_link: link,
    link_proposta: link,
    sender_name: vars.sender_name,
    nome_gerente: vars.sender_name,
    sender_title: vars.sender_title,
    empresa: vars.company_name,
    valor_proposta: vars.proposal_summary,
  };
  // Replace {{variable}} format
  let result = text.replace(VAR_PATTERN, (_, key: string) => {
    const k = key.toLowerCase();
    return map[k] ?? "";
  });
  // Replace [Nome] / [Empresa] bracket format
  result = result.replace(BRACKET_VAR_PATTERN, (_, key: string) => {
    const varKey = BRACKET_VAR_MAP[key.toLowerCase()];
    if (!varKey) return `[${key}]`;
    if (varKey === "proposal_link") return link;
    return vars[varKey] ?? `[${key}]`;
  });
  // Empty contact_name leaves "Prezado(a) ," — fix only that greeting, not CSS/HTML elsewhere.
  if (!vars.contact_name.trim()) {
    result = result.replace(/Prezado\(a\)\s+,/gi, "Prezado(a),");
  }
  // Empty proposal_link (unfrozen wording or no share token): drop the link and the "Confira a proposta:" label
  // right next to it. Other headings ending in ":" (e.g. before a list) are left alone.
  if (!hasLink) {
    for (const [pattern, replacement] of EMPTY_LINK_CLEANUP) result = result.replace(pattern, replacement);
    result = result
      .replace(/\s+(<\/p>)/gi, "$1")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  return result;
}

export async function loadDefaultEmailTemplate(tenantId: string): Promise<EmailTemplate | null> {
  const sb = supabaseAdmin();
  const { data } = await sb
    .from("email_templates")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("active", true)
    .eq("is_default", true)
    .limit(1)
    .maybeSingle();

  if (!data) {
    const { data: fallback } = await sb
      .from("email_templates")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("active", true)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    return normalizeTemplate(fallback);
  }
  return normalizeTemplate(data);
}

/**
 * Loads an email template for a specific flow. Priority:
 *   1. explicit templateId
 *   2. an active template whose flow_type matches (prefer is_default within the flow)
 *   3. the global default template (intro)
 * Falls back gracefully if the flow_type column has not been migrated yet.
 */
export async function loadEmailTemplateForFlow(
  tenantId: string,
  flowType?: string | null,
  templateId?: string | null,
): Promise<EmailTemplate | null> {
  const sb = supabaseAdmin();

  if (templateId) {
    const { data } = await sb
      .from("email_templates")
      .select("*")
      .eq("id", templateId)
      .eq("tenant_id", tenantId)
      .eq("active", true)
      .maybeSingle();
    if (data) return normalizeTemplate(data);
  }

  if (flowType && flowType !== "intro") {
    const { data, error } = await sb
      .from("email_templates")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("active", true)
      .eq("flow_type", flowType)
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    // If flow_type column doesn't exist yet, fall through to the default template.
    if (!error && data) return normalizeTemplate(data);
  }

  return loadDefaultEmailTemplate(tenantId);
}

function normalizeTemplate(row: Record<string, unknown> | null): EmailTemplate | null {
  if (!row) return null;
  let variables: string[] = [];
  const raw = row.variables;
  if (Array.isArray(raw)) variables = raw as string[];
  else if (typeof raw === "string") {
    try {
      variables = JSON.parse(raw) as string[];
    } catch {
      variables = [];
    }
  }
  return { ...(row as unknown as EmailTemplate), variables };
}

export async function generateEmailWithTemplate(args: {
  template: EmailTemplate;
  variables: EmailTemplateVariables;
  companyName: string;
  proposalTitle: string;
}): Promise<{ output: EmailOutput; templateId: string; templateName: string } | null> {
  const { template } = args;
  const filledSubject = replaceTemplateVariables(template.subject, args.variables);
  const filledHtml = replaceTemplateVariables(template.body_html, args.variables);
  const filledText = replaceTemplateVariables(template.body_text ?? "", args.variables);

  const hasLink = Boolean(args.variables.proposal_link.trim());
  const system = [
    "You personalize Coritiba FC sponsorship outreach emails in Brazilian Portuguese.",
    hasLink
      ? "You receive a pre-filled HTML email template. Improve warmth and clarity while keeping structure, links, and sender signature."
      : "You receive a pre-filled HTML email template. Improve warmth and clarity while keeping structure and sender signature. No proposal link is available yet — do NOT include, invent, or reference any URL or 'Ver Proposta' button; invite a reply or short call instead.",
    "Do NOT leave any {{variable}} placeholders. Do NOT use [Nome] or bracket placeholders.",
    "Return valid JSON only.",
  ].join("\n");

  const user = [
    `Company: ${args.companyName}`,
    `Proposal: ${args.proposalTitle}`,
    "",
    "Filled subject:",
    filledSubject,
    "",
    "Filled HTML template (personalize prose, keep links and signature):",
    filledHtml,
    "",
    "Filled plain text reference:",
    filledText,
    "",
    `Return JSON: { "subject": "...", "body_text": "...", "body_html": "..." }`,
  ].join("\n");

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const claude = await invokeClaude<unknown>({
        system,
        messages: [{ role: "user", content: user }],
        json: true,
        maxTokens: 900,
        temperature: 0.45,
      });
      const vr = validateAiOutput(emailOutputSchema, claude.json, {
        workflow: "email.template",
      });
      if (!vr.ok || !vr.data) continue;

      let subject = vr.data.subject;
      let bodyHtml = vr.data.body_html ?? `<p>${vr.data.body_text.replace(/\n/g, "</p><p>")}</p>`;
      let bodyText = vr.data.body_text;

      if (hasUnresolvedVariables(subject + bodyHtml + bodyText).length > 0) {
        subject = replaceTemplateVariables(subject, args.variables);
        bodyHtml = replaceTemplateVariables(bodyHtml, args.variables);
        bodyText = replaceTemplateVariables(bodyText, args.variables);
      }

      // Ensure proposal link CTA is present even if Claude omitted it
      bodyHtml = injectProposalLinkIfMissing(bodyHtml, args.variables.proposal_link);
      bodyText = injectProposalLinkTextIfMissing(bodyText, args.variables.proposal_link);

      return {
        output: { subject, body_text: bodyText, body_html: bodyHtml },
        templateId: template.id,
        templateName: template.name,
      };
    } catch {
      /* retry */
    }
  }

  if (hasUnresolvedVariables(filledSubject + filledHtml).length > 0) return null;

  // Ensure every email has a proposal link CTA even if the template omits it.
  // We append a minimal branded block only when: proposal_link is non-empty
  // AND neither the filled HTML nor text already contains the link.
  const ensuredHtml = injectProposalLinkIfMissing(filledHtml, args.variables.proposal_link);
  const ensuredText = injectProposalLinkTextIfMissing(
    filledText || filledHtml.replace(/<[^>]+>/g, " "),
    args.variables.proposal_link
  );

  return {
    output: {
      subject: filledSubject,
      body_text: ensuredText,
      body_html: ensuredHtml,
    },
    templateId: template.id,
    templateName: template.name,
  };
}

/**
 * Wraps all external http(s) links with a click-tracking redirect endpoint
 * so we can record when the recipient clicks a link in the email.
 * Skips our own tracking endpoints and unsubscribe links.
 */
export function wrapLinksForTracking(html: string, emailId: string, appUrl: string): string {
  if (!emailId || !appUrl) return html;
  return html.replace(
    /href="(https?:\/\/[^"]+)"/g,
    (match, url: string) => {
      if (url.includes("/api/emails/") || url.includes(UNSUBSCRIBE_PATH)) return match;
      return `href="${appUrl}/api/emails/${emailId}/click?url=${encodeURIComponent(url)}"`;
    }
  );
}

/**
 * Appends a 1x1 tracking pixel just before </body> (or at end) so we can
 * detect when the recipient opens the email.
 */
export function injectTrackingPixel(html: string, emailId: string, appUrl: string): string {
  if (!emailId || !appUrl) return html;
  const pixel = `<img src="${appUrl}/api/emails/${emailId}/pixel" width="1" height="1" style="display:none" alt="" />`;
  if (html.includes("</body>")) return html.replace("</body>", `${pixel}</body>`);
  return html + pixel;
}

/**
 * Appends a "Ver Proposta" CTA button to the HTML body if the template
 * does not already include the proposal link.
 */
function injectProposalLinkIfMissing(html: string, proposalLink: string): string {
  if (!proposalLink || html.includes(proposalLink)) return html;
  const ctaBlock = `
<div style="margin:24px 0;text-align:center;">
  <a href="${proposalLink}"
     style="display:inline-block;background:#006B3F;color:#ffffff;font-weight:700;font-size:15px;
            text-decoration:none;padding:14px 32px;border-radius:8px;">
    Ver Proposta Completa →
  </a>
</div>
<p style="font-size:12px;color:#888;text-align:center;">
  Ou acesse: <a href="${proposalLink}" style="color:#006B3F;">${proposalLink}</a>
</p>`;
  // Insert before closing </body> or append at end
  if (html.includes("</body>")) return html.replace("</body>", `${ctaBlock}</body>`);
  return html + ctaBlock;
}

function injectProposalLinkTextIfMissing(text: string, proposalLink: string): string {
  if (!proposalLink || text.includes(proposalLink)) return text;
  return text + `\n\nVer Proposta Completa: ${proposalLink}`;
}

/**
 * Appends an LGPD-compliant footer with unsubscribe link before </body>.
 */
export function injectNewsletterFooter(html: string, recipientEmail: string, appUrl: string, unsubscribeUrl?: string): string {
  // A signed link for this one recipient when the caller has one; the old unsigned link only for callers that do not.
  const unsub = unsubscribeUrl ?? `${appUrl}${UNSUBSCRIBE_PATH}?email=${encodeURIComponent(recipientEmail)}`;
  const footer = `
<div style="margin-top:32px;padding-top:16px;border-top:1px solid #e5e7eb;text-align:center;font-size:11px;color:#9ca3af;line-height:1.6">
  <p>Coritiba FC · Departamento Comercial · Rua Campo Comprido, 669 · Curitiba/PR</p>
  <p>Você está recebendo esta mensagem porque seu contato consta na lista de relacionamento comercial do Coritiba FC.</p>
  <p><a href="${unsub}" style="color:#6b7280">${LGPD_UNSUBSCRIBE_LINK_TEXT}</a></p>
</div>`;
  if (html.includes("</body>")) return html.replace("</body>", `${footer}</body>`);
  return html + footer;
}

/**
 * The default sender for ONE tenant. It used to have no tenant filter, so an email for one club could
 * be signed with another club's team member, and with several default senders configured the lookup
 * quietly fell back to the generic name.
 */
export async function resolveDefaultSender(sb: ReturnType<typeof supabaseAdmin>, tenantId: string) {
  let senderName = "Departamento Comercial";
  let senderTitle = "";
  let memberId: string | null = null;
  try {
    const { data: sender, error } = await sb
      .from("team_members")
      .select("id, full_name, title")
      .eq("tenant_id", tenantId)
      .eq("default_sender", true)
      .eq("active", true)
      .limit(1)
      .maybeSingle();
    // An email is only signed as a named person while that person is an authorized sender;
    // otherwise it goes out as the generic "Departamento Comercial".
    if (!error && sender && (await senderAuthorization(sb, tenantId, sender.id as string)).authorized) {
      senderName = sender.full_name ?? senderName;
      senderTitle = sender.title ?? "";
      memberId = sender.id as string;
    }
  } catch {
    /* non-fatal */
  }
  return { senderName, senderTitle, memberId };
}
