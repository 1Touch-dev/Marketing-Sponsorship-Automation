import { NextRequest, NextResponse } from "next/server";
import {
  abCookieName,
  parseAbVariant,
  parseProposalAbConfig,
  pickNewCookieVariant,
  type AbVariant,
} from "@/lib/proposals/ab-test";

/**
 * For /proposals/view/[token]: if the proposal has a running A/B test,
 * ensure cookie msa_pab_<proposalId> is A or B so SSR can render without flicker.
 */
export async function ensureProposalAbCookie(
  req: NextRequest,
  res: NextResponse,
  shareToken: string,
): Promise<void> {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key || !shareToken) return;

  try {
    const r = await fetch(
      `${base}/rest/v1/proposals?share_token=eq.${encodeURIComponent(shareToken)}&select=id,ab_test_config&limit=1`,
      {
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          Accept: "application/json",
        },
        cache: "no-store",
      },
    );
    if (!r.ok) return;
    const rows = (await r.json()) as Array<{ id: string; ab_test_config: unknown }>;
    const row = rows[0];
    if (!row?.id) return;

    const config = parseProposalAbConfig(row.ab_test_config);
    if (!config || config.status === "archived") return;
    if (config.winner === "A" || config.winner === "B" || config.status === "winner_selected") {
      return; // no sticky needed; server uses winner
    }
    // running (or legacy config without status)
    if (config.status && config.status !== "running") return;

    const name = abCookieName(row.id);
    const existing = parseAbVariant(req.cookies.get(name)?.value);
    const value: AbVariant = existing ?? pickNewCookieVariant();
    if (!existing) {
      res.cookies.set(name, value, {
        path: "/",
        maxAge: 60 * 60 * 24 * 180,
        sameSite: "lax",
        httpOnly: false, // readable if needed; SSR uses request cookies
        secure: process.env.NODE_ENV === "production",
      });
    }
  } catch {
    // Never block the share page on A/B cookie failure
  }
}
