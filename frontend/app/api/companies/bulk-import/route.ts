import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { recordAudit } from "@/lib/audit/log";
import { fetchAndStoreCompanyLogo } from "@/lib/companies/logo-enrichment";
import { requirePermission } from "@/lib/auth/server-permission";
import { loadCompanyIndex, existingEntity } from "@/lib/accounts/store";
import { registrableDomain, type CompanyKey } from "@/lib/accounts/dedup";
import { userActor } from "@/lib/identity/actor";
import { parseCompaniesCsv } from "@/lib/contacts/csv-import";

export const runtime = "nodejs";
export const maxDuration = 60;

interface ImportResult {
  row: number;
  company_name: string;
  status: "created" | "duplicate" | "error";
  message?: string;
  id?: string;
}

function isValidUrl(url: string): boolean {
  if (!url) return true;
  // Must start with http:// or https:// to be considered valid in this context
  if (!url.startsWith("http://") && !url.startsWith("https://")) return false;
  try {
    const parsed = new URL(url);
    // Must have a real hostname (at least one dot or be localhost)
    return parsed.hostname.includes(".") || parsed.hostname === "localhost";
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  const auth = await requirePermission("create_company");
  if ("error" in auth) return auth.error;

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }
    if (!file.name.toLowerCase().endsWith(".csv")) {
      return NextResponse.json({ error: "File must be a .csv" }, { status: 400 });
    }

    const text = await file.text();
    const { rows, hasNameColumn } = parseCompaniesCsv(text);

    if (!hasNameColumn) {
      return NextResponse.json(
        { error: "The first line of the file has no company_name column. Use a header such as: company_name,industry,website,country,notes." },
        { status: 400 },
      );
    }

    if (rows.length === 0) {
      return NextResponse.json(
        { error: "CSV is empty or has no valid rows. Check headers: company_name, industry, website, country, notes" },
        { status: 400 },
      );
    }

    if (rows.length > 500) {
      return NextResponse.json({ error: "Maximum 500 rows per import" }, { status: 400 });
    }

    const sb = supabaseAdmin();

    // Duplicates are judged on structure (CNPJ, website, then name), not just
    // the typed name, and rows earlier in the same file count too.
    const index: CompanyKey[] = await loadCompanyIndex(sb, auth.user.tenant_id);

    const results: ImportResult[] = [];
    let created = 0;
    let duplicates = 0;
    let errors = 0;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowNum = row.line; // line number in the file, header included

      // Validate required field
      if (!row.company_name || row.company_name.length < 2) {
        results.push({
          row: rowNum,
          company_name: row.company_name || "(empty)",
          status: "error",
          message: "Company name too short (min 2 chars)",
        });
        errors++;
        continue;
      }

      // Validate website if provided
      if (row.website && !isValidUrl(row.website)) {
        results.push({
          row: rowNum,
          company_name: row.company_name,
          status: "error",
          message: `Invalid website URL: ${row.website}`,
        });
        errors++;
        continue;
      }

      // Duplicate check
      const { existing: sameEntity, related } = existingEntity({ company_name: row.company_name, website: row.website ?? null, domain: registrableDomain(row.website) }, index);
      // The company form lets "same name, different website" through with a warning. A file import has nobody to
      // answer the warning, so the same name on file is treated as the same company and the row is skipped.
      const sameNameOther = related.find((r) => r.verdict.reasons.some((x) => x.startsWith("same name but different websites")));
      const existing = sameEntity ?? sameNameOther?.company ?? null;
      if (existing) {
        results.push({
          row: rowNum,
          company_name: row.company_name,
          status: "duplicate",
          message: `Looks like "${existing.company_name}", which already exists`,
        });
        duplicates++;
        continue;
      }

      // Normalize website — keep as-is since validation already requires http(s)://
      const website = row.website ?? null;

      // Insert
      const { data: inserted, error } = await sb
        .from("companies")
        .insert({
          tenant_id: auth.user.tenant_id,
          company_name: row.company_name,
          industry: row.industry ?? null,
          website,
          country: row.country ?? "BR",
          notes: row.notes ?? null,
          status: "prospect",
        })
        .select("id")
        .single();

      if (error) {
        results.push({
          row: rowNum,
          company_name: row.company_name,
          status: "error",
          message: error.message,
        });
        errors++;
      } else {
        index.push({ id: inserted.id, company_name: row.company_name, website, domain: registrableDomain(website) }); // prevent intra-batch duplicates
        results.push({
          row: rowNum,
          company_name: row.company_name,
          status: "created",
          id: inserted.id,
        });
        created++;
        // Fire-and-forget logo scrape — don't block the CSV import loop on network I/O.
        if (website) {
          void fetchAndStoreCompanyLogo({
            companyId: inserted.id,
            website,
            companyName: row.company_name,
          }).catch(() => {});
        }
      }
    }

    // Audit log for the bulk import (entity_id must be null or UUID — use null for bulk)
    await recordAudit({ actor: userActor(auth.user),
      entity_type: "company",
      entity_id: null,
      action: "company.bulk_import",
      metadata: {
        total_rows: rows.length,
        created,
        duplicates,
        errors,
        imported_via: "csv",
      },
    });

    return NextResponse.json({
      summary: {
        total: rows.length,
        created,
        duplicates,
        errors,
      },
      results,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET() {
  // Return CSV template
  const csv = [
    "company_name,industry,website,country,notes",
    "Example Company,Technology,https://example.com,BR,Notes about the company",
    "Outro Exemplo,FMCG / Food & Beverage,https://outro.com.br,BR,",
  ].join("\n");

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv",
      "Content-Disposition": 'attachment; filename="companies_template.csv"',
    },
  });
}
