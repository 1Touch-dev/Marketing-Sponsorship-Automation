import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/server-permission";
import { PAGE_SIZE } from "@/lib/email-ab/audience";

export const runtime = "nodejs";

const LIMIT = 50;

/** Strip characters that have meaning inside a PostgREST `.or()` / ilike filter. */
function safeTerm(raw: string): string {
  return raw.replace(/[%*,()\\_]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

/**
 * GET /api/emails/ab-audience?type=companies|contacts&q=...
 * Search for the A/B audience picker (first 50 matches). Same permission as creating a test.
 */
export async function GET(req: Request) {
  const auth = await requirePermission("edit_proposal");
  if ("error" in auth) return auth.error;

  const url = new URL(req.url);
  const type = url.searchParams.get("type");
  const q = safeTerm(url.searchParams.get("q") ?? "");
  const sb = supabaseAdmin();
  const tenantId = auth.user.tenant_id;

  if (type === "companies") {
    let query = sb
      .from("companies")
      .select("id, company_name, industry")
      .eq("tenant_id", tenantId)
      .order("company_name")
      .limit(LIMIT);
    if (q) query = query.ilike("company_name", `%${q}%`);
    const { data, error } = await query;
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const rows = (data ?? []) as Array<{ id: string; company_name: string; industry: string | null }>;

    // Contact counts for just these companies (paged: >1000 rows is possible).
    const counts: Record<string, number> = {};
    if (rows.length > 0) {
      const ids = rows.map((r) => r.id);
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data: cs, error: cErr } = await sb
          .from("contacts")
          .select("company_id")
          .eq("tenant_id", tenantId)
          .in("company_id", ids)
          .order("id")
          .range(from, from + PAGE_SIZE - 1);
        if (cErr) return NextResponse.json({ error: cErr.message }, { status: 500 });
        for (const c of (cs ?? []) as Array<{ company_id: string }>) {
          counts[c.company_id] = (counts[c.company_id] ?? 0) + 1;
        }
        if ((cs ?? []).length < PAGE_SIZE) break;
      }
    }
    return NextResponse.json({
      data: rows.map((r) => ({
        id: r.id,
        name: r.company_name,
        industry: r.industry,
        contact_count: counts[r.id] ?? 0,
      })),
    });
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
