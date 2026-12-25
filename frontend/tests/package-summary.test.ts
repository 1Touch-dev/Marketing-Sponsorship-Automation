import test from "node:test";
import assert from "node:assert/strict";
import { packagePromptBlock, type PackagePromptLine } from "../lib/inventory/package-summary";

const line = (name: string, price: number | null, quantity = 1): PackagePromptLine => ({
  name,
  quantity,
  scope: "season",
  slot_timing: null,
  price_agreed: price,
});

test("all priced: package total includes quantities and per-unit price is labelled", () => {
  const block = packagePromptBlock([line("Placa LED", 50_000), line("Camisa", 10_000, 3)]);
  assert.match(block, /^\n\nSPONSORSHIP PACKAGE SELECTED \(use these exact items in the proposal\):\n/);
  assert.match(block, /- Placa LED × 1 \(season\) — R\$50\.000\n/);
  assert.match(block, /- Camisa × 3 \(season\) — R\$10\.000 each \(R\$30\.000 total\)/);
  assert.match(block, /\nPackage total: R\$80\.000$/);
});

test("mixed priced and price-on-request: never presents the partial sum as the package total", () => {
  const block = packagePromptBlock([line("Placa LED", 50_000), line("Naming rights", null), line("Meet & greet", null, 2)]);
  assert.doesNotMatch(block, /Package total:/);
  assert.match(block, /Priced items subtotal: R\$50\.000\. 2 item\(s\) are price on request/);
  assert.match(block, /Do not state a total package price/);
  assert.match(block, /- Naming rights × 1 \(season\) — price on request\n/);
  assert.match(block, /- Meet & greet × 2 \(season\) — price on request\n/);
});

test("none priced: no amount at all, and the model is told not to invent one", () => {
  const block = packagePromptBlock([line("Naming rights", null), line("Meet & greet", null)]);
  assert.doesNotMatch(block, /R\$/);
  assert.match(block, /No prices are set for these items \(price on request\)\. Do not state or invent any package price\./);
});

test("zero price is price on request, not R$ 0", () => {
  const block = packagePromptBlock([line("Placa LED", 50_000), line("Brinde", 0)]);
  assert.match(block, /- Brinde × 1 \(season\) — price on request/);
  assert.doesNotMatch(block, /R\$0\b/);
  assert.match(block, /Priced items subtotal: R\$50\.000\. 1 item\(s\) are price on request/);
});

test("slot timing is kept next to the scope", () => {
  const block = packagePromptBlock([{ ...line("Telão", 5_000), slot_timing: "intervalo" }]);
  assert.match(block, /- Telão × 1 \(season \/ intervalo\) — R\$5\.000/);
});

test("empty package gives no block", () => {
  assert.equal(packagePromptBlock([]), "");
});
