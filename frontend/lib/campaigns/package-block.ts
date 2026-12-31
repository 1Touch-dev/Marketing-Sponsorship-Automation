/** The package the club chose for a campaign, as text for the proposal prompt. Only included items count. Prices are not stated here. */
export function packageBlock(items: Array<{ name?: string | null; quantity?: number | null; included?: boolean | null }>): string | null {
  const lines = items
    .filter((i) => i.included !== false && i.name && String(i.name).trim() !== "")
    .map((i) => `- ${String(i.name).trim()} × ${Math.max(1, Math.floor(Number(i.quantity) || 1))}`);
  if (lines.length === 0) return null;
  return [
    "Package chosen by the club for this campaign (these are the inventory items on offer):",
    ...lines,
    "Describe these items in the proposal. Do not promise inventory that is not in this list.",
  ].join("\n");
}
