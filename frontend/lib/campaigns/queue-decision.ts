/**
 * The approvals queue sends "approved" / "rejected" for a campaign, but the campaign_status column only holds
 * draft, selected, archived and active (there is no "approved" or "rejected" value, so writing them fails).
 * Approving makes the campaign active (the state the proposal wizard offers); rejecting archives it. Either way it
 * leaves the queue, which lists draft and selected campaigns only. Pre-approval for unattended batch runs stays a
 * separate, explicit action on the campaign (POST /api/campaigns/[id]/preapprove).
 */
export const CAMPAIGN_QUEUE_DECISIONS = { approved: "active", rejected: "archived" } as const;

export type CampaignQueueDecision = keyof typeof CAMPAIGN_QUEUE_DECISIONS;

export function campaignStatusForDecision(decision: unknown): "active" | "archived" | null {
  return typeof decision === "string" && Object.prototype.hasOwnProperty.call(CAMPAIGN_QUEUE_DECISIONS, decision)
    ? CAMPAIGN_QUEUE_DECISIONS[decision as CampaignQueueDecision]
    : null;
}
