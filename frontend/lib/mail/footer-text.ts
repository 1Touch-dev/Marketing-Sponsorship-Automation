/**
 * The exact unsubscribe wording we put at the bottom of our own emails. Replies quote it back,
 * so the reply opt-out check (lib/contacts/model.ts) removes it before looking for "please stop".
 * Keep the senders and that check on these constants so the two cannot drift apart.
 */

/** Link text in the HTML outreach footer (lib/mail/outreach.ts). */
export const OUTREACH_UNSUBSCRIBE_LINK_TEXT = "Não quero mais receber estas mensagens";

/** Start of the plain-text outreach footer line; the signed link follows it. */
export const outreachTextFooterPrefix = (club: string) => `Para não receber mais mensagens do ${club} Patrocínios:`;

/** Start of the plain-text newsletter footer line; the signed link follows it. */
export const NEWSLETTER_TEXT_FOOTER_PREFIX = "Para não receber mais estas mensagens:";

/** Link text in the LGPD newsletter/template footer (lib/email/template-engine.ts). */
export const LGPD_UNSUBSCRIBE_LINK_TEXT = "Descadastrar-se desta lista";

/** Path of our unsubscribe endpoint, present in every footer link. */
export const UNSUBSCRIBE_PATH = "/api/newsletter/unsubscribe";
