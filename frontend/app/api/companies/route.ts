import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { companyCreateSchema } from "@/lib/validators";
import { recordAudit } from "@/lib/audit/log";
import { enqueueCrmSync } from "@/lib/crm/sync";
import { pushContext, person } from "@/lib/pipedrive/context";
import { fetchAndStoreCompanyLogo } from "@/lib/companies/logo-enrichment";
import { requirePermission } from "@/lib/auth/server-permission";
import { getCurrentTenant } from "@/lib/tenants/current";
import { CORITIBA_TENANT_ID } from "@/lib/tenants/types";
import { loadCompanyIndex, loadFullCompanyIndex } from "@/lib/accounts/store";
import { creationDecision, findCandidates, findExistingCompany, normalizeCnpj, registrableDomain } from "@/lib/accounts/dedup";
import { userActor } from "@/lib/identity/actor";
import { idempotent } from "@/lib/idempotency";
import { syncPrimaryContactFromCompany } from "@/lib/companies/sync-primary-contact";
import { sanitizeSearchTerm } from "@/lib/search/or-ilike";
import { callOwnRoute } from "@/lib/auth/internal-call";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const sb = supabaseAdmin();
  const tenant = await getCurrentTenant();
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim() ?? "";
  const industry = searchParams.get("industry")?.trim() ?? "";
  const limit = Math.min(parseInt(searchParams.get("limit") ?? "500", 10), 500);

  let query = sb
    .from("companies")
    .select("id, company_name, industry, website, country, status, contact_email, contact_name, logo_url, created_at")
    .eq("tenant_id", tenant?.id ?? CORITIBA_TENANT_ID)
    .order("company_name", { ascending: true })
    .limit(limit);

  if (industry) {
    const safeIndustry = sanitizeSearchTerm(industry);
    if (safeIndustry) query = query.ilike("industry", `%${safeIndustry}%`);
  }
  if (q) {
    const safe = sanitizeSearchTerm(q);
    if (!safe) return NextResponse.json([]);
    query = query.ilike("company_name", `%${safe}%`);
  }

  const { data, error } = await query;
  if (error) return NextResponse.json([]);

  // Add each company's derived stage (directory / researched / qualified). Before
  // migration 0058 the view does not exist and the field is simply absent.
  const rows = data ?? [];
  const ids = rows.map((r) => r.id);
  const stageById = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data: stages } = await (sb as any).from("company_account_stage").select("company_id, stage").in("company_id", ids.slice(i, i + 100));
    for (const st of (stages ?? []) as Array<{ company_id: string; stage: string }>) stageById.set(st.company_id, st.stage);
  }
  return NextResponse.json(stageById.size > 0 ? rows.map((r) => ({ ...r, account_stage: stageById.get(r.id) ?? "directory" })) : rows);
}

async function postHandler(req: Request) {
  const auth = await requirePermission("create_company");
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = companyCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload", issues: parsed.error.issues }, { status: 400 });
  }

  const sb = supabaseAdmin();

  // A likely duplicate stops here unless the person says it is a different company.
  // A related company (a parent, a subsidiary) does not stop anything: it is a separate account.
  if (parsed.data.cnpj && !normalizeCnpj(parsed.data.cnpj)) {
    return NextResponse.json({ error: "cnpj must have 14 digits" }, { status: 400 });
  }
  if (parsed.data.skip_existing) {
    const all = await loadFullCompanyIndex(sb, auth.user.tenant_id);
    if (!all.ok) return NextResponse.json({ error: all.error }, { status: all.status });
    const existing = findExistingCompany({ company_name: parsed.data.company_name, website: parsed.data.website || null }, all.value);
    if (existing) return NextResponse.json({ data: existing, skipped: true }, { status: 200 });
  }
  const index = await loadCompanyIndex(sb, auth.user.tenant_id);
  const candidates = findCandidates(
    { id: "(new)", company_name: parsed.data.company_name, website: parsed.data.website || null, domain: registrableDomain(parsed.data.website), cnpj: parsed.data.cnpj ?? null },
    index.filter((c) => !c.duplicate_of_id),
  );
  if (creationDecision(candidates) === "block" && !parsed.data.confirm_distinct) {
    return NextResponse.json(
      {
        error: "A company that looks like this one already exists. Open it instead, or confirm this is a different company.",
        code: "possible_duplicate",
        candidates: candidates.filter((c) => c.verdict.kind === "same_entity").map((c) => ({ id: c.company.id, company_name: c.company.company_name, ...c.verdict })),
      },
      { status: 409 },
    );
  }
  if (parsed.data.parent_company_id) {
    if (!parsed.data.relationship_to_parent) return NextResponse.json({ error: "relationship_to_parent is required with a parent" }, { status: 400 });
    if (!index.some((c) => c.id === parsed.data.parent_company_id)) return NextResponse.json({ error: "Parent company not found" }, { status: 404 });
  }

  const { data, error } = await sb
    .from("companies")
    .insert({
      tenant_id: auth.user.tenant_id,
      ...(parsed.data.cnpj ? { cnpj: normalizeCnpj(parsed.data.cnpj) } : {}),
      ...(parsed.data.parent_company_id ? { parent_company_id: parsed.data.parent_company_id, relationship_to_parent: parsed.data.relationship_to_parent } : {}),
      company_name: parsed.data.company_name,
      industry: parsed.data.industry ?? null,
      website: parsed.data.website || null,
      country: parsed.data.country ?? "BR",
      notes: parsed.data.notes ?? null,
      status: parsed.data.status ?? "prospect",
      segment: parsed.data.segment ?? "local",
      company_size: parsed.data.company_size ?? "medium",
      business_type: parsed.data.business_type ?? "B2C",
      pipeline_stage: parsed.data.pipeline_stage ?? "prospect",
      contact_name: parsed.data.contact_name ?? null,
      contact_email: parsed.data.contact_email || null,
      contact_phone: parsed.data.contact_phone ?? null,
    })
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await syncPrimaryContactFromCompany(sb, {
    tenantId: auth.user.tenant_id,
    companyId: data.id,
    fullName: parsed.data.contact_name,
    email: parsed.data.contact_email,
    phone: parsed.data.contact_phone,
  });

  await recordAudit({ actor: userActor(auth.user),
    entity_type: "company",
    entity_id: data.id,
    action: "company.created",
    metadata: { company_name: data.company_name },
  });

  // ── Fire-and-forget: auto-trigger competitor discovery in background ────────
  // We kick this off without awaiting so the response returns immediately.
  // The discovery runs async and populates competitors + differentiators.
  callOwnRoute(`/api/companies/${data.id}/discover`, { tenantId: auth.user.tenant_id, service: "company-created" }).catch(() => {
    // Silently fail — discovery is non-blocking, can be retried from the UI
  });

  // ── Fire-and-forget: auto-scrape logo so it's ready for image generation
  // without a manual "Re-fetch Logo" click (James: logos should just show up).
  void fetchAndStoreCompanyLogo({
    companyId: data.id,
    website: data.website,
    companyName: data.company_name,
  }).catch(() => {
    // Silently fail — logo can still be fetched manually or re-tried in bulk
  });

  // ── Fire-and-forget: sync to Pipedrive as Organization ───────────────────
  void enqueueCrmSync({
    entity_type: "company",
    entity_id: data.id,
    operation: "create",
    payload: {
      company_name: data.company_name,
      website: data.website,
      industry: data.industry,
      segment: data.segment,
      city: null,
    },
  }, pushContext(supabaseAdmin(), auth.user.tenant_id, person(auth.user.email), "company_created", data.id)).catch(err => console.error("[CRM] company sync failed", err));

  return NextResponse.json(
    {
      data,
      discovery_triggered: true,
      related_candidates: candidates.filter((c) => c.verdict.kind === "related").map((c) => ({ id: c.company.id, company_name: c.company.company_name, ...c.verdict })),
    },
    { status: 201 },
  );
}

export const POST = idempotent("companies.create", postHandler);
