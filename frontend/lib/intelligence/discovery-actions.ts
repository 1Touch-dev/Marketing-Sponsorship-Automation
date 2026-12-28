/** Requests made by the Apify discovery panel. */

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export async function requestDiscovery<T extends { persisted?: boolean }>(opts: {
  companyId: string;
  force: boolean;
  onResult: (result: T) => void;
  refresh: () => void;
  fetchImpl?: FetchLike;
}): Promise<T> {
  const res = await (opts.fetchImpl ?? fetch)("/api/intelligence/discover", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ company_id: opts.companyId, force_refresh: opts.force, background: false }),
  });
  const d = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(d.error ?? "Discovery failed");
  opts.onResult(d);
  // An unsaved result only exists in the panel, and a refresh can remount it.
  if (d.persisted === true) opts.refresh();
  return d;
}

/** Save a discovered competitor/brand with status=competitor. An existing company counts as saved. */
export async function saveDiscoveredCompany(opts: {
  name: string;
  domain?: string;
  onSaved: (name: string) => void;
  fetchImpl?: FetchLike;
}): Promise<{ ok: boolean; id?: string; error?: string }> {
  const { name, domain } = opts;
  try {
    const res = await (opts.fetchImpl ?? fetch)("/api/companies", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        company_name: name,
        website: domain ? (domain.startsWith("http") ? domain : `https://${domain}`) : null,
        status: "competitor",
        pipeline_stage: "competitor",
        notes: "Added automatically from competitor intelligence discovery.",
        skip_existing: true,
      }),
    });
    const d = await res.json();
    if (!res.ok) return { ok: false, error: d.error ?? "Save failed" };
    opts.onSaved(name);
    return { ok: true, id: d.data?.id };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Network error" };
  }
}
