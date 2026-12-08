import { formatDateOnly } from "@/lib/utils";

export type CampaignPickerOption = {
  id: string;
  title: string;
  company_name: string | null;
  created_at: string | null;
};

/** Label: `Title — Company · dd/mm/yyyy` (missing company → No company). */
export function campaignOptionLabel(c: CampaignPickerOption): string {
  const title = c.title?.trim() || "Untitled campaign";
  const company = c.company_name?.trim() || "No company";
  const date = formatDateOnly(c.created_at);
  return `${title} — ${company} · ${date}`;
}

/** Case-insensitive match on title or company. Empty query matches all. */
export function matchesCampaignQuery(c: CampaignPickerOption, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const title = (c.title ?? "").toLowerCase();
  const company = (c.company_name ?? "").toLowerCase();
  return title.includes(q) || company.includes(q);
}
