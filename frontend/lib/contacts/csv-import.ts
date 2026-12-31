/**
 * Reading the contacts CSV. Spreadsheets saved by Excel in Brazil use a byte-order mark and
 * semicolons, and call the column "E-mail", so all of that is accepted.
 */

export interface CsvRow {
  /** line number in the file, so messages point at the right row */
  line: number;
  email: string;
  full_name?: string;
  title?: string;
  department?: string;
  seniority?: string;
  phone?: string;
  linkedin_url?: string;
  source?: string;
  confidence?: string;
  notes?: string;
  company_name?: string;
}

export type ParsedCsv = { rows: CsvRow[]; hasEmailColumn: boolean };

const EMAIL_HEADERS = ["email", "e-mail", "email address", "e-mail address", "endereco de email", "endereço de e-mail", "endereço de email", "correio eletronico"];

function normalizeHeader(h: string): string {
  const name = h.trim().replace(/^"|"$/g, "").trim().toLowerCase();
  if (EMAIL_HEADERS.includes(name)) return "email";
  const aliases: Record<string, string> = {
    nome: "full_name",
    "full name": "full_name",
    cargo: "title",
    "job title": "title",
    empresa: "company_name",
    company: "company_name",
    "company name": "company_name",
    telefone: "phone",
    departamento: "department",
    observacoes: "notes",
    "observações": "notes",
  };
  return aliases[name] ?? name;
}

function pickDelimiter(headerLine: string): string {
  const counts = [",", ";", "\t"].map((d) => ({ d, n: headerLine.split(d).length - 1 }));
  counts.sort((a, b) => b.n - a.n);
  return counts[0].n > 0 ? counts[0].d : ",";
}

function splitLine(line: string, delimiter: string): string[] {
  const values: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let c = 0; c < line.length; c++) {
    const ch = line[c];
    if (ch === '"') {
      if (inQuotes && line[c + 1] === '"') {
        current += '"';
        c++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      values.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  values.push(current.trim());
  return values;
}

export type CsvRecord = { line: number; values: Record<string, string> };

/**
 * Reads any CSV: strips the byte-order mark, picks comma / semicolon / tab from the first line,
 * and returns every non-blank line with its real line number in the file.
 */
export function readCsv(
  input: string,
  normalize: (header: string) => string = (h) => h.trim().replace(/^"|"$/g, "").trim().toLowerCase(),
): { header: string[]; records: CsvRecord[] } {
  const text = input.replace(/^\uFEFF/, "");
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  if (lines.length < 2) return { header: [], records: [] };

  const delimiter = pickDelimiter(lines[0]);
  const header = splitLine(lines[0], delimiter).map(normalize);
  const records: CsvRecord[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const parts = splitLine(line, delimiter);
    const values: Record<string, string> = {};
    header.forEach((h, idx) => {
      values[h] = (parts[idx] ?? "").trim();
    });
    if (Object.values(values).some((v) => v)) records.push({ line: i + 1, values });
  }
  return { header, records };
}

export function parseContactsCsv(input: string): ParsedCsv {
  const { header, records } = readCsv(input, normalizeHeader);
  const hasEmailColumn = header.includes("email");

  const rows: CsvRow[] = [];
  for (const rec of records) {
    const row = rec.values;
    rows.push({
        line: rec.line,
        email: (row.email ?? "").toLowerCase(),
        full_name: row.full_name || row.name || undefined,
        title: row.title || undefined,
        department: row.department || undefined,
        seniority: row.seniority ? row.seniority.toLowerCase().replace(/[\s-]+/g, "_") : undefined,
        phone: row.phone || undefined,
        linkedin_url: row.linkedin_url || row.linkedin || undefined,
        source: row.source || "csv",
        confidence: row.confidence || undefined,
        notes: row.notes || undefined,
        company_name: row.company_name || undefined,
      });
  }
  return { rows, hasEmailColumn };
}

const COMPANY_ALIASES: Record<string, string> = {
  company: "company_name",
  "company name": "company_name",
  empresa: "company_name",
  nome: "company_name",
  "nome da empresa": "company_name",
  "razão social": "company_name",
  "razao social": "company_name",
  setor: "industry",
  segmento: "industry",
  site: "website",
  pais: "country",
  "país": "country",
  observacoes: "notes",
  "observações": "notes",
};

export interface CompanyCsvRow {
  /** line number in the file */
  line: number;
  company_name: string;
  industry?: string;
  website?: string;
  country?: string;
  notes?: string;
}

export function parseCompaniesCsv(input: string): { rows: CompanyCsvRow[]; hasNameColumn: boolean } {
  const { header, records } = readCsv(input, (h) => {
    const name = h.trim().replace(/^"|"$/g, "").trim().toLowerCase();
    return COMPANY_ALIASES[name] ?? name;
  });
  return {
    hasNameColumn: header.includes("company_name"),
    rows: records.map((r) => ({
      line: r.line,
      company_name: r.values.company_name ?? "",
      industry: r.values.industry || undefined,
      website: r.values.website || undefined,
      country: r.values.country || "BR",
      notes: r.values.notes || undefined,
    })),
  };
}
