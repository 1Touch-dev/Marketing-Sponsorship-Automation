/** Campaign vs email A/B kind helpers (pure — safe for unit tests). */

export type AbTestKind = "email" | "campaign";

export function normalizeAbKind(raw: unknown): AbTestKind {
  return raw === "campaign" ? "campaign" : "email";
}

/**
 * When kind=campaign, both campaign ids are required, must be uuids, and must differ.
 * Returns null when valid; otherwise an error message.
 */
export function validateCampaignKindIds(
  kind: AbTestKind,
  campaignAId: string | null | undefined,
  campaignBId: string | null | undefined,
): string | null {
  if (kind !== "campaign") return null;
  const a = typeof campaignAId === "string" ? campaignAId.trim() : "";
  const b = typeof campaignBId === "string" ? campaignBId.trim() : "";
  if (!a || !b) return "Campaign A/B requires campaign_a_id and campaign_b_id";
  const uuidRe =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuidRe.test(a) || !uuidRe.test(b)) {
    return "campaign_a_id and campaign_b_id must be valid uuids";
  }
  if (a === b) return "campaign_a_id and campaign_b_id must be different campaigns";
  return null;
}

export function campaignLabel(
  id: string | null | undefined,
  title: string | null | undefined,
): string {
  if (!id) return "campaign removed";
  if (title?.trim()) return title.trim();
  return "campaign removed";
}
