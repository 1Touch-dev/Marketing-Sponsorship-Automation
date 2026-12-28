import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseCompanySubTab, parseCompanyTab, withTabParam, writeTabParam } from "../lib/companies/detail-tabs";
import { requestDiscovery, saveDiscoveredCompany } from "../lib/intelligence/discovery-actions";
import { findExistingCompany, type CompanyKey } from "../lib/accounts/dedup";
import { loadFullCompanyIndex } from "../lib/accounts/store";
import { companyCreateSchema } from "../lib/validators";

const root = path.join(__dirname, "..");
const source = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

function fakeFetch(body: unknown, status = 200) {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  return { calls, fetchImpl };
}

test("tab params accept known values and fall back otherwise", () => {
  assert.equal(parseCompanyTab("intelligence"), "intelligence");
  assert.equal(parseCompanyTab(["crm", "outreach"]), "crm");
  assert.equal(parseCompanyTab("nope"), "overview");
  assert.equal(parseCompanyTab(undefined), "overview");
  assert.equal(parseCompanySubTab("discover"), "discover");
  assert.equal(parseCompanySubTab("nope"), "intelligence");
  assert.equal(parseCompanySubTab(undefined), "intelligence");
});

test("writing a tab param keeps the rest of the URL", () => {
  assert.equal(withTabParam("https://x.test/companies/1?tab=intelligence&foo=1#top", "sub", "discover"), "/companies/1?tab=intelligence&foo=1&sub=discover#top");
  assert.equal(withTabParam("https://x.test/companies/1?tab=intelligence&sub=discover", "tab", "crm"), "/companies/1?tab=crm&sub=discover");
});

test("writeTabParam passes null state so Next syncs the URL", () => {
  const seen: unknown[][] = [];
  const g = globalThis as { window?: unknown };
  g.window = { location: { href: "https://x.test/companies/1" }, history: { replaceState: (...args: unknown[]) => seen.push(args) } };
  try {
    writeTabParam("tab", "intelligence");
  } finally {
    delete g.window;
  }
  assert.deepEqual(seen, [[null, "", "/companies/1?tab=intelligence"]]);
});

test("the company page restores and writes both tabs", async () => {
  (globalThis as { React?: typeof React }).React = React;
  const { CompanyDetailTabs } = await import("../components/companies/company-detail-tabs");
  const html = renderToStaticMarkup(
    React.createElement(CompanyDetailTabs, { overview: "O", crm: "C", intelligence: "I", outreach: "R", initialTab: "intelligence" }),
  );
  assert.match(html, /<div class="">I<\/div>/);
  assert.match(html, /<div class="hidden">O<\/div>/);

  const page = source("app/companies/[id]/page.tsx");
  assert.match(page, /initialTab=\{parseCompanyTab\(searchParams\?\.tab\)\}/);
  assert.match(page, /initialSubTab=\{parseCompanySubTab\(searchParams\?\.sub\)\}/);
  assert.match(source("components/companies/company-detail-tabs.tsx"), /writeTabParam\("tab", t\.key\)/);

  const analysis = source("app/companies/[id]/company-ai-analysis.tsx");
  assert.match(analysis, /useState<CompanySubTab>\(initialSubTab\)/);
  assert.match(analysis, /const setActiveTab = useCallback\(\(next: CompanySubTab\) => \{\s*setActiveTabState\(next\);\s*writeTabParam\("sub", next\);/);
  assert.equal(analysis.match(/setActiveTabState\(/g)?.length, 1);
});

async function discoveryRefreshes(body: unknown, status = 200) {
  let refreshes = 0;
  let results = 0;
  const { calls, fetchImpl } = fakeFetch(body, status);
  const run = requestDiscovery<{ persisted?: boolean }>({
    companyId: "c1",
    force: false,
    onResult: () => results++,
    refresh: () => refreshes++,
    fetchImpl,
  });
  return { run, calls, counts: () => ({ refreshes, results }) };
}

test("an unsaved discovery run does not refresh", async () => {
  const r = await discoveryRefreshes({ competitors: [], persisted: false });
  await r.run;
  assert.deepEqual(r.counts(), { refreshes: 0, results: 1 });
  assert.equal(r.calls[0].url, "/api/intelligence/discover");
});

test("a saved discovery run refreshes", async () => {
  const r = await discoveryRefreshes({ competitors: [{ name: "A" }], persisted: true });
  await r.run;
  assert.deepEqual(r.counts(), { refreshes: 1, results: 1 });
});

test("a failed discovery run throws without refreshing", async () => {
  const r = await discoveryRefreshes({ error: "boom", persisted: true }, 500);
  await assert.rejects(r.run, /boom/);
  assert.deepEqual(r.counts(), { refreshes: 0, results: 0 });
});

test("Add to Companies asks to skip existing companies and marks the name saved", async () => {
  for (const [body, status] of [[{ data: { id: "new" } }, 201], [{ data: { id: "old" }, skipped: true }, 200]] as const) {
    const saved: string[] = [];
    const { calls, fetchImpl } = fakeFetch(body, status);
    const res = await saveDiscoveredCompany({ name: "Condor", domain: "condor.com.br", onSaved: (n) => saved.push(n), fetchImpl });
    assert.equal(res.ok, true);
    assert.deepEqual(saved, ["Condor"]);
    assert.equal(calls[0].url, "/api/companies");
    assert.equal(calls[0].body.skip_existing, true);
    assert.equal(calls[0].body.website, "https://condor.com.br");
    assert.equal(companyCreateSchema.parse(calls[0].body).skip_existing, true);
  }

  const saved: string[] = [];
  const { fetchImpl } = fakeFetch({ error: "nope" }, 500);
  const res = await saveDiscoveredCompany({ name: "Condor", onSaved: (n) => saved.push(n), fetchImpl });
  assert.deepEqual(res, { ok: false, error: "nope" });
  assert.deepEqual(saved, []);
});

test("the panel uses the helpers and does not refresh after Add to Companies", () => {
  const panel = source("components/intelligence/apify-discovery-panel.tsx");
  assert.match(panel, /requestDiscovery<DiscoveryResult>\(/);
  const save = panel.slice(panel.indexOf("async function handleSaveCompany"), panel.indexOf("const SaveButton"));
  assert.match(save, /saveDiscoveredCompany\(/);
  assert.match(save, /setSavedNames\(/);
  assert.doesNotMatch(save, /router\.refresh\(\);/);
});

const index: CompanyKey[] = [
  { id: "1", company_name: "Condor Super Center", website: "https://www.condor.com.br/" },
  { id: "2", company_name: "Banco Itaú", website: null },
  { id: "3", company_name: "!!!", website: null },
];

test("findExistingCompany matches the same name or the same domain", () => {
  assert.equal(findExistingCompany({ company_name: "banco itau", website: "https://other.com" }, index)?.id, "2");
  assert.equal(findExistingCompany({ company_name: "Condor", website: "https://loja.condor.com.br" }, index)?.id, "1");
  assert.equal(findExistingCompany({ company_name: "Electrolux", website: "https://electrolux.com.br" }, index), null);
  assert.equal(findExistingCompany({ company_name: "???", website: null }, index), null);
  assert.equal(findExistingCompany({ company_name: "Banco Itaú (planta PR)", website: null }, index), null);
});

function fakeDb(rows: CompanyKey[], fail = false) {
  return {
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        order: () => q,
        range: async (from: number, to: number) => (fail ? { data: null, error: { message: "down" } } : { data: rows.slice(from, to + 1), error: null }),
      };
      return q;
    },
  };
}

test("loadFullCompanyIndex reads every page and reports failures", async () => {
  const rows = Array.from({ length: 1001 }, (_, i) => ({ id: String(i), company_name: `Co ${i}` }));
  const all = await loadFullCompanyIndex(fakeDb(rows), "t");
  assert.ok(all.ok);
  assert.equal(all.value.length, 1001);
  assert.deepEqual(await loadFullCompanyIndex(fakeDb([], true), "t"), { ok: false, status: 500, error: "down" });
});

test("POST /api/companies returns an existing company before inserting", () => {
  const route = source("app/api/companies/route.ts");
  const skip = route.indexOf("if (parsed.data.skip_existing)");
  const ret = route.indexOf("if (existing) return NextResponse.json({ data: existing, skipped: true }, { status: 200 });");
  assert.ok(skip > 0 && ret > skip);
  assert.ok(ret < route.indexOf("creationDecision(candidates)"));
  assert.ok(ret < route.indexOf(".insert("));
  assert.match(route.slice(skip, ret), /if \(!all\.ok\) return NextResponse\.json/);
});
