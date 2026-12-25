export type PackagePromptLine = {
  name: string;
  quantity: number;
  scope: string;
  slot_timing: string | null;
  price_agreed: number | null;
};

const brl = (n: number) => `R$${n.toLocaleString("pt-BR")}`;

/** A missing, zero or non-numeric price means "price on request", never R$ 0. */
function unitPrice(line: PackagePromptLine): number | null {
  const p = line.price_agreed;
  return typeof p === "number" && Number.isFinite(p) && p > 0 ? p : null;
}

/**
 * The selected-package block for the proposal AI prompt. A sum of only the priced
 * items is never presented as the package total.
 */
export function packagePromptBlock(lines: PackagePromptLine[]): string {
  if (lines.length === 0) return "";

  let pricedSum = 0;
  let unpriced = 0;
  const rows = lines.map((l) => {
    const where = `(${l.scope}${l.slot_timing ? " / " + l.slot_timing : ""})`;
    const head = `- ${l.name} × ${l.quantity} ${where}`;
    const price = unitPrice(l);
    if (price === null) {
      unpriced += 1;
      return `${head} — price on request`;
    }
    const lineTotal = price * l.quantity;
    pricedSum += lineTotal;
    return l.quantity > 1 ? `${head} — ${brl(price)} each (${brl(lineTotal)} total)` : `${head} — ${brl(price)}`;
  });

  let total: string;
  if (unpriced === 0) {
    total = `Package total: ${brl(pricedSum)}`;
  } else if (unpriced === lines.length) {
    total = "No prices are set for these items (price on request). Do not state or invent any package price.";
  } else {
    total = `Priced items subtotal: ${brl(pricedSum)}. ${unpriced} item(s) are price on request, so the full package total is not known. Do not state a total package price, and do not present this subtotal as the total.`;
  }

  return `\n\nSPONSORSHIP PACKAGE SELECTED (use these exact items in the proposal):\n${rows.join("\n")}\n${total}`;
}
