import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { z } from "zod";
import { extractDomainFromEmail } from "@/lib/intelligence/domain-resolution";
import { requirePermission } from "@/lib/auth/server-permission";
import { resolveTenantId } from "@/lib/tenants/current";
import { idempotent } from "@/lib/idempotency";
import { callOwnRoute } from "@/lib/auth/internal-call";
import { contactIssueMessage, contactKey, mergeIntoExisting } from "@/lib/contacts/merge";

export const runtime = "nodejs";

const contactSchema = z.object({
  company_id: z.string().uuid(),
  email: z.string().email(),
  full_name: z.string().optional().nullable(),
  title: z.string().optional().nullable(),
  department: z.string().optional().nullable(),
  seniority: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  linkedin_url: z.string().optional().nullable(),
  source: z.enum(["hunter", "apollo", "manual", "linkedin"]).default("manual"),
  confidence: z.number().int().min(0).max(100).optional().nullable(),
  notes: z.string().optional().nullable(),
});

const bulkSchema = z.object({
  contacts: z.array(contactSchema).min(1).max(50),
});

export async function GET(req: Request) {
  const sb = supabaseAdmin();
  const tenantId = await resolveTenantId();
  const { searchParams } = new URL(req.url);
  const companyId = searchParams.get("company_id");

  let query = sb
    .from("contacts")
    .select("*")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false });

  if (companyId) query = query.eq("company_id", companyId);

  const { data, error } = await query.limit(200);
  if (error) {
    // Gracefully handle missing table (migration not yet applied)
    if (error.message?.includes("does not exist") || error.code === "42P01") {
      return NextResponse.json([]);
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json(data ?? []);
}

async function postHandler(req: Request) {
  const auth = await requirePermission("edit_company");
  if ("error" in auth) return auth.error;

  const sb = supabaseAdmin();
  const body = await req.json().catch(() => ({}));

  // Support both single contact and bulk
  const isBulk = Array.isArray(body.contacts);
  const parsed = isBulk
    ? bulkSchema.safeParse(body)
    : contactSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: contactIssueMessage(parsed.error.issues), issues: parsed.error.issues }, { status: 400 });
  }

  const submitted = (
    isBulk
      ? (parsed.data as z.infer<typeof bulkSchema>).contacts
      : [parsed.data as z.infer<typeof contactSchema>]
  ).map((c) => ({ ...c, tenant_id: auth.user.tenant_id }));

  // A contact that already exists keeps the details this request leaves empty.
  const { data: existingRows } = await sb
    .from("contacts")
    .select("*")
    .eq("tenant_id", auth.user.tenant_id)
    .in("company_id", [...new Set(submitted.map((c) => c.company_id))])
    .in("email", submitted.map((c) => c.email));
  const existingByKey = new Map((existingRows ?? []).map((r) => [contactKey(String(r.company_id), String(r.email)), r as Record<string, unknown>]));
  const contactsToInsert = submitted.map((c) => mergeIntoExisting(c, existingByKey.get(contactKey(c.company_id, c.email))));

  const { data, error } = await sb
    .from("contacts")
    .upsert(contactsToInsert, { onConflict: "company_id,email", ignoreDuplicates: false })
    .select("*");

  if (error) {
    if (error.message?.includes("does not exist") || error.code === "42P01") {
      return NextResponse.json(
        { error: "Contacts table not yet created. Apply migration 0021 in Supabase SQL editor first.", migration_needed: "0021" },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // ── CRM-contact-driven enrichment ────────────────────────────────────────
  // For each unique company whose contacts we just saved, if the company has no
  // website, extract a domain from the saved emails and trigger enrichment.
  void triggerContactDrivenEnrichment(contactsToInsert, auth.user.tenant_id).catch(() => {});

  return NextResponse.json({
    saved: data?.length ?? 0,
    contacts: data,
    message: `${data?.length ?? 0} contact${(data?.length ?? 0) !== 1 ? "s" : ""} saved successfully`,
  });
}

async function triggerContactDrivenEnrichment(
  contacts: Array<{ company_id: string; email: string }>,
  tenantId: string,
): Promise<void> {
  const sb = supabaseAdmin();

  // Collect unique company IDs
  const companyIds = [...new Set(contacts.map((c) => c.company_id).filter(Boolean))];
  if (companyIds.length === 0) return;

  // For each company, check if it has a website; if not, enrich
  const { data: companies } = await sb
    .from("companies")
    .select("id, website")
    .eq("tenant_id", tenantId)
    .in("id", companyIds);

  for (const company of companies ?? []) {
    if (company.website) continue; // Already has domain

    // Check if any of the new contacts for this company has a corporate domain
    const companyContacts = contacts.filter((c) => c.company_id === company.id);
    const hasCorporateDomain = companyContacts.some(
      (c) => !!extractDomainFromEmail(c.email)
    );

    if (!hasCorporateDomain) continue;

    // Fire-and-forget enrich call
    await callOwnRoute("/api/intelligence/enrich", {
      tenantId,
      service: "contact-added",
      body: { company_id: company.id },
      signal: AbortSignal.timeout(5_000),
    }).catch(() => {});
  }
}

export const POST = idempotent("contacts.create", postHandler);
