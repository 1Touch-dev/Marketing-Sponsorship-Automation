import { NextRequest, NextResponse } from "next/server";
import { PORTAL_COOKIE } from "@/lib/portal/session";
import { portalUrl } from "@/lib/portal/redirect";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const res = NextResponse.redirect(portalUrl(req, "/portal/login"));
  res.cookies.delete(PORTAL_COOKIE);
  return res;
}
