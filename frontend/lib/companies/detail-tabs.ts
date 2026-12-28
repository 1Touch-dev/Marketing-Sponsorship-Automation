/** Company page tabs kept in the URL (?tab=intelligence&sub=discover), so a reload or remount stays put. */

export const COMPANY_TABS = ["overview", "crm", "intelligence", "outreach"] as const;
export type CompanyTab = (typeof COMPANY_TABS)[number];

export const COMPANY_SUB_TABS = ["intelligence", "competitors", "scrape", "serp", "discover", "contacts"] as const;
export type CompanySubTab = (typeof COMPANY_SUB_TABS)[number];

type ParamValue = string | string[] | null | undefined;

function pick<T extends string>(allowed: readonly T[], value: ParamValue, fallback: T): T {
  const v = Array.isArray(value) ? value[0] : value;
  return allowed.includes(v as T) ? (v as T) : fallback;
}

export function parseCompanyTab(value: ParamValue): CompanyTab {
  return pick(COMPANY_TABS, value, "overview");
}

export function parseCompanySubTab(value: ParamValue): CompanySubTab {
  return pick(COMPANY_SUB_TABS, value, "intelligence");
}

/** The same URL with one query parameter changed. */
export function withTabParam(href: string, key: "tab" | "sub", value: string): string {
  const url = new URL(href, "http://localhost");
  url.searchParams.set(key, value);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function writeTabParam(key: "tab" | "sub", value: string): void {
  if (typeof window === "undefined") return;
  // null lets Next sync the new URL into its router state, so router.refresh() keeps it.
  window.history.replaceState(null, "", withTabParam(window.location.href, key, value));
}
