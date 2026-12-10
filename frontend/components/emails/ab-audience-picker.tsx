"use client";

import { useEffect, useState } from "react";
import { Label } from "@/components/ui/label";
import {
  audienceEstimate,
  SKIP_LABELS,
  type AudienceMode,
  type AudienceValue,
  type PickedCompany,
  type PickedContact,
} from "@/lib/email-ab/audience-client";

const MODES: Array<{ id: AudienceMode; label: string }> = [
  { id: "companies", label: "Companies" },
  { id: "contacts", label: "Contacts" },
  { id: "paste", label: "Paste" },
];

/** Debounced first-50 search against /api/emails/ab-audience. */
function useSearch<T>(
  type: "companies" | "contacts",
  q: string,
  enabled: boolean,
  withContactsOnly?: boolean,
) {
  const [rows, setRows] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ type, q });
        if (type === "companies") {
          params.set("with_contacts", withContactsOnly === false ? "0" : "1");
        }
        const res = await fetch(`/api/emails/ab-audience?${params.toString()}`);
        const json = await res.json().catch(() => ({}));
        if (!alive) return;
        if (!res.ok) {
          setErr(json.error ?? "Search failed");
          setRows([]);
        } else {
          setErr(null);
          setRows(json.data ?? []);
        }
      } catch (e) {
        if (alive) setErr(e instanceof Error ? e.message : String(e));
      } finally {
        if (alive) setLoading(false);
      }
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [type, q, enabled, withContactsOnly]);
  return { rows, loading, err };
}

export function AbAudiencePicker({
  value,
  onChange,
  idPrefix,
  pastePlaceholder,
}: {
  value: AudienceValue;
  onChange: (v: AudienceValue) => void;
  idPrefix: string;
  pastePlaceholder?: string;
}) {
  const [q, setQ] = useState("");
  const [withContactsOnly, setWithContactsOnly] = useState(true);
  const companies = useSearch<PickedCompany & { industry?: string | null }>(
    "companies",
    q,
    value.mode === "companies",
    withContactsOnly,
  );
  const contacts = useSearch<{
    id: string;
    email: string;
    name: string | null;
    company_name: string | null;
  }>("contacts", q, value.mode === "contacts");
  const est = audienceEstimate(value);

  function setMode(mode: AudienceMode) {
    setQ("");
    onChange({ ...value, mode });
  }
  function toggleCompany(c: PickedCompany) {
    const has = value.companies.some((x) => x.id === c.id);
    onChange({
      ...value,
      companies: has
        ? value.companies.filter((x) => x.id !== c.id)
        : [...value.companies, { id: c.id, name: c.name, contact_count: c.contact_count }],
    });
  }
  function toggleContact(c: PickedContact) {
    const has = value.contacts.some((x) => x.id === c.id);
    onChange({
      ...value,
      contacts: has ? value.contacts.filter((x) => x.id !== c.id) : [...value.contacts, c],
    });
  }

  const emptyCompanies = value.companies.filter((c) => c.contact_count === 0);

  return (
    <div data-testid="ab-audience-picker">
      <Label>Audience</Label>
      <div className="mt-1 inline-flex rounded-md border p-0.5" role="tablist">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={value.mode === m.id}
            data-testid={`ab-mode-${m.id}`}
            onClick={() => setMode(m.id)}
            className={`rounded px-3 py-1 text-sm ${
              value.mode === m.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {value.mode === "paste" ? (
        <div className="mt-2">
          <label htmlFor={`${idPrefix}-paste`} className="text-xs text-muted-foreground">
            One per line: email or email,FirstName. Use simulator / throwaway addresses for one-offs.
          </label>
          <textarea
            id={`${idPrefix}-paste`}
            className="mt-1 min-h-[100px] w-full rounded-md border bg-background px-3 py-1.5 text-sm font-mono"
            value={value.paste}
            onChange={(e) => onChange({ ...value, paste: e.target.value })}
            placeholder={pastePlaceholder ?? "success@simulator.amazonses.com,Ana\nbounce@simulator.amazonses.com"}
          />
        </div>
      ) : (
        <div className="mt-2 space-y-2">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={value.mode === "companies" ? "Search companies…" : "Search by name or email…"}
            className="w-full rounded-md border bg-background px-3 py-1.5 text-sm"
            data-testid="ab-audience-search"
          />
          {value.mode === "companies" && (
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={withContactsOnly}
                onChange={(e) => setWithContactsOnly(e.target.checked)}
                data-testid="ab-with-contacts-only"
              />
              Only companies with contacts
            </label>
          )}
          {(value.mode === "companies" ? companies.err : contacts.err) && (
            <p className="text-sm text-destructive" role="alert">
              {value.mode === "companies" ? companies.err : contacts.err}
            </p>
          )}
          <div className="max-h-56 overflow-y-auto rounded-md border" data-testid="ab-audience-list">
            {value.mode === "companies" &&
              companies.rows.map((c) => (
                <label key={c.id} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-accent">
                  <input
                    type="checkbox"
                    checked={value.companies.some((x) => x.id === c.id)}
                    onChange={() => toggleCompany(c)}
                  />
                  <span className="flex-1 truncate">{c.name}</span>
                  <span className={`text-xs ${c.contact_count === 0 ? "text-amber-700" : "text-muted-foreground"}`}>
                    {c.contact_count === 0 ? "no contacts" : `${c.contact_count} contact${c.contact_count === 1 ? "" : "s"}`}
                  </span>
                </label>
              ))}
            {value.mode === "contacts" &&
              contacts.rows.map((c) => (
                <label key={c.id} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-accent">
                  <input
                    type="checkbox"
                    checked={value.contacts.some((x) => x.id === c.id)}
                    onChange={() => toggleContact(c)}
                  />
                  <span className="flex-1 truncate">
                    {c.name || "(no name)"} <span className="text-muted-foreground">· {c.email}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">{c.company_name ?? ""}</span>
                </label>
              ))}
            {(value.mode === "companies" ? companies : contacts).loading && (
              <p className="px-3 py-2 text-xs text-muted-foreground">Searching…</p>
            )}
            {!(value.mode === "companies" ? companies : contacts).loading &&
              (value.mode === "companies" ? companies.rows : contacts.rows).length === 0 && (
                <p className="px-3 py-2 text-xs text-muted-foreground">No matches.</p>
              )}
          </div>
          <p className="text-xs text-muted-foreground">Showing the first 50 matches — type to narrow.</p>
        </div>
      )}

      <p className="mt-2 text-sm" data-testid="ab-audience-count">
        {value.mode === "companies" && `${value.companies.length} company(ies) selected · `}
        {value.mode === "contacts" && `${value.contacts.length} contact(s) selected · `}
        {est.upTo ? "up to " : ""}
        {est.count} recipient{est.count === 1 ? "" : "s"}
        {est.upTo && " (duplicates and blocked contacts are removed when you create)"}
        {est.count > 500 && <span className="text-destructive"> — over the 500 limit</span>}
      </p>
      {emptyCompanies.length > 0 && (
        <p className="mt-1 text-xs text-amber-800" data-testid="ab-audience-empty-company">
          {emptyCompanies.map((c) => c.name).join(", ")} {emptyCompanies.length === 1 ? "has" : "have"} no contacts and
          will be skipped.
        </p>
      )}
      <p className="mt-1 text-xs text-muted-foreground">
        Nothing is sent when you create the test. Sending needs a separate approval, and blocked contacts are checked
        again at send.
      </p>
    </div>
  );
}

/** Shown after create when some picks were dropped, instead of redirecting straight away. */
export function AbSkippedSummary({
  skipped,
  count,
  openHref,
  onOpen,
}: {
  skipped: Array<{ reason: string; email?: string; company_id?: string; contact_id?: string; detail?: string }>;
  count: number;
  openHref: string;
  onOpen: () => void;
}) {
  const byReason = new Map<string, number>();
  for (const s of skipped) byReason.set(s.reason, (byReason.get(s.reason) ?? 0) + 1);
  return (
    <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-3 text-sm text-amber-900" data-testid="ab-skipped-summary">
      <p className="font-medium">Test created with {count} recipient{count === 1 ? "" : "s"}.</p>
      <p className="mt-1">Some picks were left out:</p>
      <ul className="ml-4 mt-1 list-disc">
        {Array.from(byReason.entries()).map(([reason, n]) => (
          <li key={reason}>
            {n} — {SKIP_LABELS[reason] ?? reason}
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onOpen}
        className="mt-2 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground"
        data-href={openHref}
        data-testid="ab-open-test"
      >
        Open test
      </button>
    </div>
  );
}
