import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/server-permission";
import { parseContactsCsv } from "@/lib/contacts/csv-import";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST /api/contacts/bulk-import
 * Accepts a CSV file with contacts. If company_name is provided,
 * matches or creates the company automatically.
 */
export async function POST(req: Request) {
  const auth = await requirePermission("edit_company");
  if ("error" in auth) return auth.error;

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file) return NextResponse.json({ error: "No file provided" }, { status: 400 });
    if (!file.name.toLowerCase().endsWith(".csv")) return NextResponse.json({ error: "File must be a .csv" }, { status: 400 });

    const text = await file.text();
    const { rows, hasEmailColumn } = parseContactsCsv(text);

    if (!hasEmailColumn) {
      return NextResponse.json(
        { error: "The first line of the file has no email column. Use a header such as: email,full_name,title,company_name (the CSV template shows the layout)." },
        { status: 400 },
      );
    }

    if (rows.length === 0) {
      return NextResponse.json(
        { error: "CSV is empty or has no valid rows. Required header: email. Optional: full_name,title,department,seniority,phone,linkedin_url,company_name,notes" },
        { status: 400 },
      );
    }

    if (rows.length > 500) {
      return NextResponse.json({ error: "Maximum 500 rows per import" }, { status: 400 });
    }

    const sb = supabaseAdmin();

    // Fetch all companies for name-matching
    const { data: companies } = await sb
      .from("companies")
      .select("id, company_name")
      .eq("tenant_id", auth.user.tenant_id)
      .limit(5000);
    const companyMap = new Map((companies ?? []).map((c) => [c.company_name.toLowerCase().trim(), c.id]));

    // An email already saved on any company is a duplicate, wherever it sits
    const { data: existingContacts } = await sb
      .from("contacts")
      .select("email, companies(company_name)")
      .eq("tenant_id", auth.user.tenant_id)
      .limit(20000);
    const emailOwners = new Map<string, string>();
    for (const c of (existingContacts ?? []) as unknown as Array<{ email: string | null; companies: { company_name: string } | { company_name: string }[] | null }>) {
      const co = Array.isArray(c.companies) ? c.companies[0] : c.companies;
      if (c.email) emailOwners.set(c.email.toLowerCase(), co?.company_name ?? "another company");
    }

    let imported = 0;
    const errors: string[] = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowLabel = row.email ? `Line ${row.line} (${row.email})` : `Line ${row.line}`;

      if (!row.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) {
        errors.push(row.email ? `${rowLabel}: invalid email` : `${rowLabel}: no email address, so the row was skipped`);
        continue;
      }

      const owner = emailOwners.get(row.email);
      if (owner) {
        errors.push(`${rowLabel}: this email is already saved on ${owner}, so the row was skipped`);
        continue;
      }

      let company_id: string | null = null;

      if (row.company_name) {
        const key = row.company_name.toLowerCase().trim();
        if (companyMap.has(key)) {
          company_id = companyMap.get(key)!;
        } else {
          // Auto-create company
          const { data: newCo } = await sb
            .from("companies")
            .insert({ tenant_id: auth.user.tenant_id, company_name: row.company_name, status: "prospect", country: "BR" })
            .select("id")
            .single();
          if (newCo) {
            company_id = newCo.id;
            companyMap.set(key, newCo.id);
            errors.push(`${rowLabel}: the company "${row.company_name}" did not exist, so a new company was created for it`);
          }
        }
      }

      if (!company_id) {
        errors.push(`${rowLabel}: no company matched — skipped. Add company_name column or create company first.`);
        continue;
      }

      const confidence = row.confidence ? parseInt(row.confidence, 10) : null;
      const seniority = ["analyst", "manager", "director", "vp", "c_level"].includes(row.seniority ?? "")
        ? row.seniority
        : null;

      const { error: insErr } = await sb.from("contacts").insert({
        tenant_id: auth.user.tenant_id,
        company_id,
        email: row.email,
        full_name: row.full_name ?? null,
        title: row.title ?? null,
        department: row.department ?? null,
        seniority: seniority ?? null,
        phone: row.phone ?? null,
        linkedin_url: row.linkedin_url ?? null,
        source: row.source ?? "csv",
        confidence: confidence && !isNaN(confidence) ? confidence : null,
        notes: row.notes ?? null,
      });

      if (insErr) {
        if (insErr.message.includes("duplicate") || insErr.code === "23505") {
          errors.push(`${rowLabel}: duplicate email — skipped`);
        } else {
          errors.push(`${rowLabel}: ${insErr.message}`);
        }
      } else {
        imported++;
        emailOwners.set(row.email, row.company_name ?? "this file");
      }
    }

    return NextResponse.json({ imported, errors, total: rows.length });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Unknown error" }, { status: 500 });
  }
}

/** GET /api/contacts/bulk-import — return CSV template */
export async function GET() {
  const csv = [
    "email,full_name,title,department,seniority,phone,linkedin_url,company_name,notes",
    "maria.silva@empresa.com.br,Maria Silva,Marketing Director,Marketing,director,+55 41 99999-0001,https://linkedin.com/in/maria,Empresa Exemplo,Key decision maker",
    "joao.souza@outra.com,João Souza,CEO,Executive,c_level,+55 11 98888-0002,,Outra Empresa,CEO direct contact",
  ].join("\n");

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv",
      "Content-Disposition": 'attachment; filename="contacts_import_template.csv"',
    },
  });
}
