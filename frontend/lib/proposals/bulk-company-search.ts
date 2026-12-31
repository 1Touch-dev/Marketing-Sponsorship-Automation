/** Query for GET /api/companies used by the bulk proposal page. The API reads the name filter from `q`. */
export function bulkCompanySearchParams(search: string, industry: string): URLSearchParams {
  const params = new URLSearchParams({ limit: "50" });
  if (search.trim()) params.set("q", search.trim());
  if (industry.trim()) params.set("industry", industry.trim());
  return params;
}

/** What POST /api/proposals/generate-for-company returns for one company. */
export function generatedProposalFields(data: { proposal_id?: string; title?: string } | undefined) {
  return { proposal_id: data?.proposal_id, proposal_title: data?.title };
}
