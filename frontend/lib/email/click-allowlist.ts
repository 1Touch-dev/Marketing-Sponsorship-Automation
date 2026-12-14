/**
 * Allowlist destinations for /api/emails/[id]/click?url=...
 * Only URLs that appear in the stored email body may be redirected to.
 */

export type EmailBodyForClick = {
  id: string;
  body_html?: string | null;
  body_text?: string | null;
};

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function normalizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(safeDecode(trimmed));
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  return parsed.href;
}

/** Collect absolute http(s) destinations present in the email body. */
export function urlsInEmailBody(email: EmailBodyForClick): Set<string> {
  const out = new Set<string>();
  const html = email.body_html ?? "";
  const text = email.body_text ?? "";

  const hrefRe = /href\s*=\s*["']([^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = hrefRe.exec(html)) !== null) {
    const href = m[1];
    // Tracked wrapper: /api/emails/{id}/click?url=<dest>
    try {
      const u = new URL(href, "https://placeholder.local");
      if (/\/api\/emails\/[^/]+\/click$/i.test(u.pathname)) {
        const dest = u.searchParams.get("url");
        const n = dest ? normalizeUrl(dest) : null;
        if (n) out.add(n);
        continue;
      }
    } catch {
      /* fall through */
    }
    const n = normalizeUrl(href);
    if (n) out.add(n);
  }

  const bareRe = /https?:\/\/[^\s<>"')\]]+/gi;
  for (const chunk of [html, text]) {
    let bm: RegExpExecArray | null;
    while ((bm = bareRe.exec(chunk)) !== null) {
      const n = normalizeUrl(bm[0].replace(/[.,;:!?)]+$/, ""));
      if (n) out.add(n);
    }
  }

  return out;
}

export function urlAllowedInEmail(email: EmailBodyForClick, targetUrl: string): boolean {
  const want = normalizeUrl(targetUrl);
  if (!want) return false;
  const allowed = urlsInEmailBody(email);
  if (allowed.has(want)) return true;
  // Compare without trailing slash differences on path-only empties
  const wantNoSlash = want.endsWith("/") ? want.slice(0, -1) : want;
  for (const a of allowed) {
    const aNoSlash = a.endsWith("/") ? a.slice(0, -1) : a;
    if (aNoSlash === wantNoSlash) return true;
  }
  return false;
}
