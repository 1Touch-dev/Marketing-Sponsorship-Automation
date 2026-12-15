import { chromium } from "playwright";

/**
 * Branded PDF export via headless Chromium (Task 7).
 *
 * Uses Playwright's `page.pdf()` API so Chrome's default print
 * header/footer (localhost URL + timestamp) is omitted — those are wrong
 * for a document meant for an external sponsor.
 * Chromium must be installed for the pinned playwright package
 * (`npx playwright install --with-deps chromium`; also run from deploy).
 */
export async function renderUrlToPdf(
  url: string,
  opts?: { cookies?: Array<{ name: string; value: string; url: string }> },
): Promise<Buffer> {
  const browser = await chromium.launch({
    args: ["--no-sandbox"],
  });
  try {
    const context = await browser.newContext();
    if (opts?.cookies?.length) {
      await context.addCookies(opts.cookies);
    }
    const page = await context.newPage();
    await page.goto(url, { waitUntil: "networkidle", timeout: 30_000 });
    const pdf = await page.pdf({ format: "A4", printBackground: true });
    return pdf;
  } finally {
    await browser.close();
  }
}
