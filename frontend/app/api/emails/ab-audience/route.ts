import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/server-permission";
import { parseWithContactsParam } from "@/lib/email-ab/audience-client";
import { listCompaniesForAbAudience } from "@/lib/email-ab/audience-search";

export const runtime = "nodejs";

const LIMIT = 50;

/** Strip characters that have meaning inside a PostgREST `.or()` / ilike filter. */
function safeTerm(raw: string): string {
  return raw.replace(/[%*,()\\_]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

/**
 * GET /api/emails/ab-audience?type=companies|contacts&q=...&with_contacts=1|0
 * Search for the A/B audience picker (first 50 matches). Same permission as creating a test.
 */
export async function GET(req: Request) {
  const auth = await requirePermission("edit_proposal");
  if ("error" in auth) return auth.error;

  const url = new URL(req.url);
  const type = url.searchParams.get("type");
  const q = safeTerm(url.searchParams.get("q") ?? "");
  const withContactsOnly = parseWithContactsParam(url.searchParams.get("with_contacts"));
  const sb = supabaseAdmin();
  const tenantId = auth.user.tenant_id;

  if (type === "companies") {
    const listed = await listCompaniesForAbAudience(sb, tenantId, { q, withContactsOnly });
    if (!listed.ok) return NextResponse.json({ error: listed.error }, { status: 500 });
    return NextResponse.json({ data: listed.data });
  }

  if (type === "contacts") {
    let query = sb
      .from("contacts")
      .select("id, email, full_name, company_id")
      .eq("tenant_id", tenantId)
      .order("full_name", { ascending: true, nullsFirst: false })
      .order("id")
      .limit(LIMIT);
    if (q) query = query.or(`full_name.ilike.%${q}%,email.ilike.%${q}%`);
    const { data, error } = await query;
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const rows = (data ?? []) as Array<{ id: string; email: string; full_name: string | null; company_id: string | null }>;

    const companyIds = Array.from(new Set(rows.map((r) => r.company_id).filter((v): v is string => Boolean(v))));
    const names = new Map<string, string>();
    if (companyIds.length > 0) {
      const { data: cs } = await sb
        .from("companies")
        .select("id, company_name")
        .eq("tenant_id", tenantId)
        .in("id", companyIds);
      for (const c of (cs ?? []) as Array<{ id: string; company_name: string }>) names.set(c.id, c.company_name);
    }
    return NextResponse.json({
      data: rows.map((r) => ({
        id: r.id,
        email: r.email,
        name: r.full_name,
        company_id: r.company_id,
        company_name: r.company_id ? (names.get(r.company_id) ?? null) : null,
      })),
    });
  }

  return NextResponse.json({ error: "type must be companies or contacts" }, { status: 400 });
}
