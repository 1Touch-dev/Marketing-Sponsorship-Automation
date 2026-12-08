import { formatDate } from "@/lib/utils";

export type CampaignPickerOption = {
  id: string;
  title: string;
  company_name: string | null;
  created_at: string | null;
  status: string | null;
};

/** Label: `Title — Company · dd/mm/yyyy, HH:mm · status` (missing company → No company). */
export function campaignOptionLabel(c: CampaignPickerOption): string {
  const title = c.title?.trim() || "Untitled campaign";
  const company = c.company_name?.trim() || "No company";
  const when = formatDate(c.created_at);
  const status = c.status?.trim();
  const base = `${title} — ${company} · ${when}`;
  return status ? `${base} · ${status}` : base;
}

/** Case-insensitive match on title, company, or status. Empty query matches all. */
export function matchesCampaignQuery(c: CampaignPickerOption, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const title = (c.title ?? "").toLowerCase();
  const company = (c.company_name ?? "").toLowerCase();
  const status = (c.status ?? "").toLowerCase();
  return title.includes(q) || company.includes(q) || status.includes(q);
}
