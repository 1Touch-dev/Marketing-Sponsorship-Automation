/** Outbound statuses that mean the message already left via SES (or was replied to). */
export const DELIVERED_EMAIL_STATUSES = ["sent", "opened", "replied"] as const;

export type DeliveredEmailStatus = (typeof DELIVERED_EMAIL_STATUSES)[number];

export function isDeliveredEmailStatus(status: string | null | undefined): boolean {
  return !!status && (DELIVERED_EMAIL_STATUSES as readonly string[]).includes(status);
}
