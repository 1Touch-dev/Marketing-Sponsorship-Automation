import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";

// Everything reachable without a staff session is declared, with the guard it relies on, in lib/auth/public-surface.ts
// (and a test checks each one). Anything not listed there needs a staff session.
import { isPublicPath } from "@/lib/auth/public-surface";
import { sessionCookieOptions, withSessionCookieOptions } from "@/lib/auth/session-cookie";
import { pathNeedsNoIndexHeader } from "@/lib/seo/noindex";
import { ensureProposalAbCookie } from "@/lib/proposals/ab-cookie";

function withOptionalNoIndex(res: NextResponse, pathname: string): NextResponse {
  if (pathNeedsNoIndexHeader(pathname)) {
    res.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return res;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Skip auth for static assets and public paths
  if (isPublicPath(pathname)) {
    const res = withOptionalNoIndex(NextResponse.next(), pathname);
    const shareMatch = pathname.match(/^\/proposals\/view\/([^/]+)\/?$/);
    if (shareMatch?.[1]) {
      await ensureProposalAbCookie(req, res, decodeURIComponent(shareMatch[1]));
    }
    return res;
  }

  const res = withOptionalNoIndex(NextResponse.next(), pathname);

  const cookieOptions = sessionCookieOptions(req);
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookieOptions,
      cookies: {
        get(name: string) { return req.cookies.get(name)?.value; },
        set(name: string, value: string, options: Record<string, unknown>) {
          try { req.cookies.set(name, value); } catch { /* no-op */ }
          res.cookies.set(name, value, withSessionCookieOptions(options, req) as Parameters<typeof res.cookies.set>[2]);
        },
        remove(name: string, options: Record<string, unknown>) {
          try { req.cookies.set(name, ""); } catch { /* no-op */ }
          res.cookies.set(name, "", withSessionCookieOptions(options, req) as Parameters<typeof res.cookies.set>[2]);
        },
      },
    }
  );

  // Refresh and validate session — getUser() verifies with the Auth server
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    // API routes return 401
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Unauthorized", redirect: "/login" },
        { status: 401 }
      );
    }
    // UI routes redirect to /login with return path
    const loginUrl = req.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("from", encodeURIComponent(pathname));
    return NextResponse.redirect(loginUrl);
  }

  return res;
}

export const config = {
  matcher: [
    // Match all routes except Next.js internals and static files
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)",
  ],
};
