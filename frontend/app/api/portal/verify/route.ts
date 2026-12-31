import { NextRequest, NextResponse } from "next/server";
import { verifyMagicLinkToken, createSessionToken, PORTAL_COOKIE, SESSION_TTL_MS } from "@/lib/portal/session";
import { recordAudit } from "@/lib/audit/log";
import { externalActor } from "@/lib/identity/actor";
import { sessionCookieOptions } from "@/lib/auth/session-cookie";
import { portalUrl } from "@/lib/portal/redirect";

export const runtime = "nodejs";

/**
 * GET /api/portal/verify?token=...
 * Redeems a magic-link token (15 min TTL) for a 30-day portal session
 * cookie, then redirects into the dashboard.
 */
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") ?? "";
  const payload = verifyMagicLinkToken(token);
  if (!payload) {
    return NextResponse.redirect(portalUrl(req, "/portal/login?error=expired"));
  }

  const sessionToken = createSessionToken(payload.companyId, payload.email);
  const res = NextResponse.redirect(portalUrl(req, "/portal"));
  res.cookies.set(PORTAL_COOKIE, sessionToken, {
    ...sessionCookieOptions(req),
    maxAge: SESSION_TTL_MS / 1000,
  });

  await recordAudit({
    actor: externalActor(`sponsor portal: ${payload.email}`, `portal:${payload.email}`),
    entity_type: "portal_access",
    entity_id: payload.companyId,
    action: "portal.login",
    metadata: { email: payload.email },
  });

  return res;
}
