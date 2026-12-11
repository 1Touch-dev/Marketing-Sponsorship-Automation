/**
 * Email / Campaign A/B audience picker — server-side expansion + create schema + client helpers.
 * Uses an in-memory Supabase fake that behaves like PostgREST here: `.in()`, `.range()`,
 * and a hard 1000-row response cap (config.toml max_rows).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { resolveAudience, MAX_AUDIENCE, ID_CHUNK } from "../lib/email-ab/audience";
import { createSchema } from "../lib/email-ab/create-schema";
import {
  audienceEstimate,
  audienceIsEmpty,
  audiencePayload,
  missingFirstNames,
  parseWithContactsParam,
  rankCompaniesForPicker,
  EMPTY_AUDIENCE,
} from "../lib/email-ab/audience-client";
import { listCompaniesForAbAudience } from "../lib/email-ab/audience-search";

const T1 = "00000000-0000-0000-0000-000000000001";
const T2 = "00000000-0000-0000-0000-000000000002";
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

type Row = Record<string, any>;
function fakeSb(tables: Record<string, Row[]>, opts: { failTable?: string; calls?: string[] } = {}) {
  return {
    from(name: string) {
      const filters: Array<(r: Row) => boolean> = [];
      let orders: string[] = [];
      let from = 0;
      let to = Infinity;
      let lim = Infinity;
      const run = () => {
        if (opts.failTable === name) return { data: null, error: { message: `boom ${name}`, code: "XX000" } };
        let rows = (tables[name] ?? []).filter((r) => filters.every((f) => f(r)));
        for (const col of [...orders].reverse()) rows = [...rows].sort((a, b) => String(a[col]).localeCompare(String(b[col])));
        rows = rows.slice(from, Math.min(to + 1, from + lim));
        return { data: rows.slice(0, 1000), error: null }; // PostgREST max_rows
      };
      const c: any = {
        select: () => c,
        eq: (col: string, v: any) => (filters.push((r) => r[col] === v), c),
        in: (col: string, vals: any[]) => {
          opts.calls?.push(`${name}.in(${col}):${vals.length}`);
          assert.ok(vals.length <= ID_CHUNK, `in() chunk too large: ${vals.length}`);
          filters.push((r) => vals.includes(r[col]));
          return c;
        },
        not: (col: string, op: string, v: any) => {
          if (op === "is" && v === null) filters.push((r) => r[col] != null);
          else filters.push((r) => r[col] !== v);
          return c;
        },
        ilike: (col: string, pattern: string) => {
          const raw = pattern.replace(/^%/, "").replace(/%$/, "").toLowerCase();
          filters.push((r) => String(r[col] ?? "").toLowerCase().includes(raw));
          return c;
        },
        order: (col: string) => (orders.push(col), c),
        range: (a: number, b: number) => ((from = a), (to = b), c),
        limit: (n: number) => ((lim = n), c),
        then: (res: any, rej: any) => Promise.resolve(run()).then(res, rej),
      };
      return c;
    },
  };
}

function crm(extra: { companies?: Row[]; contacts?: Row[]; suppressions?: Row[] } = {}) {
  return fakeSb({
    companies: [
      { id: uid(1), tenant_id: T1, company_name: "Acme" },
      { id: uid(2), tenant_id: T1, company_name: "Empty Co" },
      { id: uid(3), tenant_id: T2, company_name: "Other tenant" },
      ...(extra.companies ?? []),
    ],
    contacts: [
      { id: uid(11), tenant_id: T1, company_id: uid(1), email: "Ana.Silva@acme.test", full_name: "Ana Silva", created_at: "2026-01-01" },
      { id: uid(12), tenant_id: T1, company_id: uid(1), email: "bob@acme.test", full_name: null, created_at: "2026-01-02" },
      { id: uid(13), tenant_id: T2, company_id: uid(3), email: "leak@other.test", full_name: "Leak", created_at: "2026-01-01" },
      ...(extra.contacts ?? []),
    ],
    contact_suppressions: extra.suppressions ?? [],
    contact_channel_checks: [],
  });
}

test("AUD-01 company_ids expand to its contacts with ids and first names", async () => {
  const r = await resolveAudience(crm(), T1, { company_ids: [uid(1)] });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.recipients.map((x) => x.email), ["ana.silva@acme.test", "bob@acme.test"]);
  assert.equal(r.recipients[0].contact_id, uid(11));
  assert.equal(r.recipients[0].company_id, uid(1));
  assert.equal(r.recipients[0].first_name, "Ana");
  assert.equal(r.recipients[1].first_name, null);
});

test("AUD-02 company with no contacts is reported as no_contacts, not silently dropped", async () => {
  const r = await resolveAudience(crm(), T1, { company_ids: [uid(1), uid(2)] });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.ok(r.skipped.some((s) => s.reason === "no_contacts" && s.company_id === uid(2)));
  assert.equal(r.recipients.length, 2);
});

test("AUD-03 contact_ids pick exact contacts", async () => {
  const r = await resolveAudience(crm(), T1, { contact_ids: [uid(12)] });
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual(r.recipients.map((x) => x.contact_id), [uid(12)]);
});

test("AUD-04 other tenant's ids are never expanded (company and contact)", async () => {
  const r = await resolveAudience(crm(), T1, { company_ids: [uid(3)], contact_ids: [uid(13), uid(11)] });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.recipients.map((x) => x.email), ["ana.silva@acme.test"]);
  assert.ok(r.skipped.some((s) => s.reason === "company_not_found" && s.company_id === uid(3)));
  assert.ok(r.skipped.some((s) => s.reason === "contact_not_found" && s.contact_id === uid(13)));
});

test("AUD-05 pasted rows: client-supplied foreign ids are stripped, own ids kept", async () => {
  const r = await resolveAudience(crm(), T1, {
    recipients: [
      { email: "x@sim.test", contact_id: uid(13), company_id: uid(3) },
      { email: "y@sim.test", contact_id: uid(12), company_id: null },
    ],
  });
  assert.ok(r.ok);
  if (!r.ok) return;
  const x = r.recipients.find((q) => q.email === "x@sim.test")!;
  assert.equal(x.contact_id, null);
  assert.equal(x.company_id, null);
  const y = r.recipients.find((q) => q.email === "y@sim.test")!;
  assert.equal(y.contact_id, uid(12));
  assert.equal(y.company_id, uid(1));
});

test("AUD-06 paste merges with picks: CRM ids win, paste only fills a missing first name", async () => {
  const r = await resolveAudience(crm(), T1, {
    company_ids: [uid(1)],
    recipients: [
      { email: "BOB@acme.test", first_name: "Roberto" }, // CRM has no first name → filled
      { email: "ana.silva@acme.test", first_name: "Anna" }, // CRM has one → CRM wins
      { email: "new@sim.test", first_name: "Nia" },
    ],
  });
  assert.ok(r.ok);
  if (!r.ok) return;
  const by = Object.fromEntries(r.recipients.map((x) => [x.email, x]));
  assert.equal(by["bob@acme.test"].first_name, "Roberto");
  assert.equal(by["bob@acme.test"].contact_id, uid(12));
  assert.equal(by["ana.silva@acme.test"].first_name, "Ana");
  assert.equal(by["new@sim.test"].first_name, "Nia");
  assert.equal(r.recipients.length, 3);
});

test("AUD-07 same email under two companies is kept once, deterministically (oldest contact wins)", async () => {
  const sb = crm({
    companies: [{ id: uid(4), tenant_id: T1, company_name: "Second" }],
    contacts: [{ id: uid(14), tenant_id: T1, company_id: uid(4), email: "bob@acme.test", full_name: "Bob", created_at: "2026-02-01" }],
  });
  const r = await resolveAudience(sb, T1, { company_ids: [uid(4), uid(1)] });
  assert.ok(r.ok);
  if (!r.ok) return;
  const bob = r.recipients.filter((x) => x.email === "bob@acme.test");
  assert.equal(bob.length, 1);
  assert.ok(r.skipped.some((s) => s.reason === "duplicate_email"));
  // oldest contact (uid 12, created 2026-01-02) wins regardless of the order the companies were picked
  assert.equal(bob[0].contact_id, uid(12));
  const again = await resolveAudience(sb, T1, { company_ids: [uid(1), uid(4)] });
  assert.ok(again.ok);
  if (again.ok) assert.equal(again.recipients.find((x) => x.email === "bob@acme.test")!.contact_id, uid(12));
});

test("AUD-08 blank / invalid contact emails are reported as invalid_email", async () => {
  const sb = crm({ contacts: [{ id: uid(15), tenant_id: T1, company_id: uid(1), email: "", full_name: "No Mail", created_at: "2026-03-01" }] });
  const r = await resolveAudience(sb, T1, { company_ids: [uid(1)] });
  assert.ok(r.ok);
  if (r.ok) assert.ok(r.skipped.some((s) => s.reason === "invalid_email" && s.contact_id === uid(15)));
});

test("AUD-09 suppressed email is removed by the standing filter and reported", async () => {
  const sb = crm({
    suppressions: [
      { tenant_id: T1, subject_kind: "email", email: "bob@acme.test", company_id: null, decision: "suppressed", reason_code: "asked_to_stop", created_at: "2026-04-01", actor: "x", actor_kind: "human", source: "t", note: null },
    ],
  });
  const r = await resolveAudience(sb, T1, { company_ids: [uid(1)] });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.recipients.map((x) => x.email), ["ana.silva@acme.test"]);
  assert.ok(r.skipped.some((s) => s.reason === "standing" && s.email === "bob@acme.test"));
});

test("AUD-10 everyone blocked → clear error, nothing to create", async () => {
  const sb = crm({
    suppressions: [
      { tenant_id: T1, subject_kind: "company", email: null, company_id: uid(1), decision: "suppressed", reason_code: "client_request", created_at: "2026-04-01", actor: "x", actor_kind: "human", source: "t", note: null },
    ],
  });
  const r = await resolveAudience(sb, T1, { company_ids: [uid(1)] });
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.status, 400);
    assert.match(r.error, /blocked/i);
  }
});

test("AUD-11 standing check unreadable → 503 'could not check', not 'empty list'", async () => {
  const sb = fakeSb(
    { companies: [{ id: uid(1), tenant_id: T1 }], contacts: [{ id: uid(11), tenant_id: T1, company_id: uid(1), email: "a@b.test", full_name: "A", created_at: "1" }] },
    { failTable: "contact_suppressions" },
  );
  const r = await resolveAudience(sb, T1, { company_ids: [uid(1)] });
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.status, 503);
    assert.match(r.error, /could not check/i);
  }
});

test("AUD-12 empty audience rejected", async () => {
  const r = await resolveAudience(crm(), T1, {});
  assert.equal(r.ok, false);
  const r2 = await resolveAudience(crm(), T1, { company_ids: [uid(2)] });
  assert.equal(r2.ok, false); // only an empty company
});

test("AUD-13 >500 after dedupe is rejected with the real number", async () => {
  const contacts: Row[] = [];
  for (let i = 0; i < MAX_AUDIENCE + 5; i++) {
    contacts.push({ id: uid(1000 + i), tenant_id: T1, company_id: uid(1), email: `p${i}@big.test`, full_name: `P${i}`, created_at: `2026-05-${String((i % 28) + 1).padStart(2, "0")}` });
  }
  const r = await resolveAudience(crm({ contacts }), T1, { company_ids: [uid(1)] });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /507|maximum per test is 500/);
});

test("AUD-14 expansion pages past the 1000-row response cap and chunks id lists", async () => {
  const contacts: Row[] = [];
  for (let i = 0; i < 2300; i++) {
    contacts.push({ id: uid(5000 + i), tenant_id: T1, company_id: uid(1), email: `q${i}@huge.test`, full_name: `Q${i}`, created_at: "2026-06-01" });
  }
  const calls: string[] = [];
  const sb = fakeSb(
    { companies: [{ id: uid(1), tenant_id: T1 }], contacts, contact_suppressions: [], contact_channel_checks: [] },
    { calls },
  );
  const r = await resolveAudience(sb, T1, { company_ids: [uid(1)] });
  // 2300 > 500 → rejected, but the message must carry the real count (proves all pages were read, not 1000)
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /^2300 recipients/);
});

test("AUD-15 many ids are queried in chunks of at most ID_CHUNK", async () => {
  const ids = Array.from({ length: 250 }, (_, i) => uid(9000 + i));
  const calls: string[] = [];
  const sb = fakeSb({ companies: [], contacts: [], contact_suppressions: [], contact_channel_checks: [] }, { calls });
  await resolveAudience(sb, T1, { company_ids: ids });
  assert.ok(calls.filter((c) => c.startsWith("companies.in")).length >= 3);
});

// ── create schema ──
const base = { name: "t", subject_a: "a", body_a: "a", subject_b: "b", body_b: "b" };

test("SCH-01 create succeeds with company_ids only", () => {
  assert.ok(createSchema.safeParse({ ...base, company_ids: [uid(1)] }).success);
});
test("SCH-02 create succeeds with contact_ids only, and with paste only", () => {
  assert.ok(createSchema.safeParse({ ...base, contact_ids: [uid(11)] }).success);
  assert.ok(createSchema.safeParse({ ...base, recipients: [{ email: "a@b.test" }] }).success);
});
test("SCH-03 empty audience is rejected", () => {
  assert.equal(createSchema.safeParse({ ...base }).success, false);
  assert.equal(createSchema.safeParse({ ...base, company_ids: [], recipients: [] }).success, false);
});
test("SCH-04 more than 500 pasted rows are rejected; bad uuid rejected", () => {
  const many = Array.from({ length: 501 }, (_, i) => ({ email: `u${i}@b.test` }));
  assert.equal(createSchema.safeParse({ ...base, recipients: many }).success, false);
  assert.equal(createSchema.safeParse({ ...base, company_ids: ["nope"] }).success, false);
});

// ── client helpers ──
test("CLI-01 payload sends only the active mode", () => {
  const v = { ...EMPTY_AUDIENCE, companies: [{ id: "c1", name: "A", contact_count: 3 }], contacts: [{ id: "k1", email: "e", name: null, company_name: null }], paste: "x@y.test,Xi" };
  assert.deepEqual(audiencePayload({ ...v, mode: "companies" }), { company_ids: ["c1"] });
  assert.deepEqual(audiencePayload({ ...v, mode: "contacts" }), { contact_ids: ["k1"] });
  assert.deepEqual(audiencePayload({ ...v, mode: "paste" }), { recipients: [{ email: "x@y.test", first_name: "Xi" }] });
});
test("CLI-02 estimate is an upper bound for companies; empty/missing-name helpers", () => {
  const v = { ...EMPTY_AUDIENCE, companies: [{ id: "c1", name: "A", contact_count: 3 }, { id: "c2", name: "B", contact_count: 0 }] };
  assert.deepEqual(audienceEstimate(v), { count: 3, upTo: true });
  assert.equal(audienceIsEmpty(EMPTY_AUDIENCE), true);
  assert.equal(audienceIsEmpty(v), false);
  assert.equal(missingFirstNames({ ...EMPTY_AUDIENCE, mode: "paste", paste: "a@b.test\nc@d.test,Cy" }), 1);
  assert.equal(missingFirstNames({ ...EMPTY_AUDIENCE, mode: "contacts", contacts: [{ id: "1", email: "e", name: null, company_name: null }] }), 1);
});

// ── company picker ranking ──
const rankCompanies = [
  { id: "z", name: "Zebra Co" },
  { id: "a", name: "Alpha Co" },
  { id: "m", name: "Mid Co" },
  { id: "b", name: "Beta Co" },
];
const rankCounts = { z: 1, a: 0, m: 5, b: 0 };

test("RANK-01 empty q: with-contacts first by count desc, then A–Z zeros", () => {
  const ranked = rankCompaniesForPicker({
    companies: rankCompanies,
    counts: rankCounts,
    q: "",
    withContactsOnly: false,
    limit: 50,
  });
  assert.deepEqual(
    ranked.map((c) => ({ id: c.id, contact_count: c.contact_count })),
    [
      { id: "m", contact_count: 5 },
      { id: "z", contact_count: 1 },
      { id: "a", contact_count: 0 },
      { id: "b", contact_count: 0 },
    ],
  );
  assert.ok(ranked.length <= 50);
});

test("RANK-02 withContactsOnly drops zero-count rows", () => {
  const ranked = rankCompaniesForPicker({
    companies: rankCompanies,
    counts: rankCounts,
    q: "",
    withContactsOnly: true,
    limit: 50,
  });
  assert.deepEqual(
    ranked.map((c) => c.id),
    ["m", "z"],
  );
  assert.ok(ranked.every((c) => c.contact_count > 0));
});

test("RANK-03 non-empty q preserves input order; filter still drops zeros", () => {
  const searched = [
    { id: "a", name: "Alpha Co" },
    { id: "m", name: "Mid Co" },
    { id: "b", name: "Beta Co" },
  ];
  const keepOrder = rankCompaniesForPicker({
    companies: searched,
    counts: rankCounts,
    q: "Co",
    withContactsOnly: false,
    limit: 50,
  });
  assert.deepEqual(
    keepOrder.map((c) => c.id),
    ["a", "m", "b"],
  );
  const filtered = rankCompaniesForPicker({
    companies: searched,
    counts: rankCounts,
    q: "Co",
    withContactsOnly: true,
    limit: 50,
  });
  assert.deepEqual(
    filtered.map((c) => c.id),
    ["m"],
  );
});

test("RANK-04 parseWithContactsParam defaults on; 0/false off", () => {
  assert.equal(parseWithContactsParam(null), true);
  assert.equal(parseWithContactsParam(""), true);
  assert.equal(parseWithContactsParam("1"), true);
  assert.equal(parseWithContactsParam("0"), false);
  assert.equal(parseWithContactsParam("false"), false);
});

// ── listing path (filter before 50 cut) ──
test("LIST-01 search with_contacts: late contact-bearing match is not dropped after 50 name hits", async () => {
  const companies: Row[] = [];
  const contacts: Row[] = [];
  for (let i = 1; i <= 55; i++) {
    const id = uid(1000 + i);
    companies.push({
      id,
      tenant_id: T1,
      company_name: `Banco ${String(i).padStart(2, "0")}`,
    });
  }
  // Only the last match (beyond alphabetical first 50) has contacts.
  const lateId = uid(1000 + 55);
  contacts.push({
    id: uid(2000),
    tenant_id: T1,
    company_id: lateId,
    email: "ops@banco55.test",
    full_name: "Ops",
    created_at: "2026-01-01",
  });

  const sb = fakeSb({ companies, contacts, contact_suppressions: [], contact_channel_checks: [] });
  const listed = await listCompaniesForAbAudience(sb as any, T1, {
    q: "Banco",
    withContactsOnly: true,
  });
  assert.ok(listed.ok, listed.ok ? "" : listed.error);
  if (!listed.ok) return;
  assert.ok(listed.data.length >= 1, "expected at least one company with contacts");
  assert.ok(
    listed.data.some((c) => c.id === lateId && c.contact_count > 0),
    "Banco 55 (past the first 50 A–Z) must appear when with_contacts is on",
  );
  assert.ok(listed.data.every((c) => c.contact_count > 0));
  assert.ok(listed.data.length <= 50);
});

