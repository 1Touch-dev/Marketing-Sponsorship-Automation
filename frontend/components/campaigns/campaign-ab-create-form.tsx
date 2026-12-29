"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { FALLBACK_FIRST_NAME, textNeedsFirstNameMerge } from "@/lib/email-ab/merge";
import {
  audienceIsEmpty,
  audiencePayload,
  EMPTY_AUDIENCE,
  missingFirstNames,
  type AudienceValue,
} from "@/lib/email-ab/audience-client";
import { AbAudiencePicker, AbSkippedSummary } from "@/components/emails/ab-audience-picker";
import {
  campaignOptionLabel,
  matchesCampaignQuery,
} from "@/lib/campaigns/ab-picker";

export type CampaignOption = {
  id: string;
  title: string;
  summary: string | null;
  cta: string | null;
  description: string | null;
  company_name: string | null;
  created_at: string | null;
  status: string | null;
};

function pitchFromCampaign(c: CampaignOption | undefined): { subject: string; body: string } {
  if (!c) return { subject: "", body: "" };
  const subject = c.title?.trim() || "Campaign pitch";
  const parts = [c.summary, c.description, c.cta ? `CTA: ${c.cta}` : null].filter(Boolean);
  const body = parts.length > 0 ? `<p>${parts.join("</p><p>")}</p>` : `<p>${subject}</p>`;
  return { subject, body };
}

function CampaignSearchPicker({
  id,
  label,
  campaigns,
  value,
  disabledId,
  onChange,
}: {
  id: string;
  label: string;
  campaigns: CampaignOption[];
  value: string;
  disabledId: string;
  onChange: (id: string) => void;
}) {
  const selected = campaigns.find((c) => c.id === value);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const filtered = useMemo(() => {
    return campaigns.filter((c) => matchesCampaignQuery(c, query)).slice(0, 50);
  }, [campaigns, query]);

  function pick(c: CampaignOption) {
    if (c.id === disabledId) return;
    onChange(c.id);
    setQuery("");
    setOpen(false);
  }

  return (
    <div className={`relative space-y-1 ${open ? "z-30" : "z-0"}`}>
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          id={id}
          type="search"
          autoComplete="off"
          className="mt-1 w-full rounded-md border bg-background py-1.5 pl-8 pr-3 text-sm"
          placeholder="Search by title or company…"
          value={open || query ? query : selected ? campaignOptionLabel(selected) : ""}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            if (!e.target.value) onChange("");
          }}
          onFocus={() => {
            setQuery("");
            setOpen(true);
          }}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          data-testid={id}
        />
      </div>
      {open && (
        <div
          className="absolute left-0 right-0 z-50 mt-1 max-h-52 w-full overflow-y-auto rounded-md border border-border bg-background shadow-lg"
          data-testid={`${id}-list`}
        >
          {filtered.length === 0 ? (
            <p className="bg-background px-3 py-2 text-sm text-muted-foreground">No matches</p>
          ) : (
            filtered.map((c) => {
              const disabled = c.id === disabledId;
              return (
                <button
                  key={c.id}
                  type="button"
                  disabled={disabled}
                  className={`w-full bg-background px-3 py-2 text-left text-sm transition-colors ${
                    disabled
                      ? "cursor-not-allowed text-muted-foreground opacity-50"
                      : "hover:bg-accent"
                  } ${c.id === value ? "bg-accent" : ""}`}
                  onMouseDown={() => pick(c)}
                >
                  {campaignOptionLabel(c)}
                </button>
              );
            })
          )}
        </div>
      )}
      {selected && (
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={campaignOptionLabel(selected)}>
            Selected: {campaignOptionLabel(selected)}
          </p>
          <button
            type="button"
            className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
            aria-label={`Clear ${label}`}
            data-testid={`${id}-clear`}
            onClick={() => {
              onChange("");
              setQuery("");
              setOpen(false);
            }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

export function CampaignAbCreateForm({ campaigns }: { campaigns: CampaignOption[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [campaignAId, setCampaignAId] = useState("");
  const [campaignBId, setCampaignBId] = useState("");
  const [subjectA, setSubjectA] = useState("");
  const [bodyA, setBodyA] = useState("");
  const [subjectB, setSubjectB] = useState("");
  const [bodyB, setBodyB] = useState("");
  const [percentA, setPercentA] = useState(50);
  const [holdoutPct, setHoldoutPct] = useState(20);
  const [audience, setAudience] = useState<AudienceValue>(EMPTY_AUDIENCE);
  const [created, setCreated] = useState<{ id: string; count: number; skipped: any[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const byId = useMemo(() => new Map(campaigns.map((c) => [c.id, c])), [campaigns]);

  useEffect(() => {
    const pitch = pitchFromCampaign(byId.get(campaignAId));
    setSubjectA(pitch.subject);
    setBodyA(pitch.body);
  }, [campaignAId, byId]);

  useEffect(() => {
    const pitch = pitchFromCampaign(byId.get(campaignBId));
    setSubjectB(pitch.subject);
    setBodyB(pitch.body);
  }, [campaignBId, byId]);

  const needsMerge = textNeedsFirstNameMerge(subjectA + bodyA + subjectB + bodyB);
  const missingNameCount = needsMerge ? missingFirstNames(audience) : 0;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!campaignAId || !campaignBId) {
      setError("Pick two campaigns.");
      return;
    }
    if (campaignAId === campaignBId) {
      setError("Campaign A and B must be different.");
      return;
    }
    if (audienceIsEmpty(audience)) {
      setError("Pick at least one company or contact, or paste recipients.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/emails/ab-tests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          kind: "campaign",
          campaign_a_id: campaignAId,
          campaign_b_id: campaignBId,
          subject_a: subjectA,
          body_a: bodyA,
          subject_b: subjectB,
          body_b: bodyB,
          percent_a: percentA,
          holdout_pct: holdoutPct,
          ...audiencePayload(audience),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? "Failed to create");
        return;
      }
      if (Array.isArray(json.skipped) && json.skipped.length > 0) {
        setCreated({ id: json.data.id, count: json.assignment_count ?? 0, skipped: json.skipped });
        return;
      }
      router.push(`/campaigns/ab/${json.data.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      className="space-y-4 rounded-lg border bg-card p-4"
      data-testid="campaign-ab-create-form"
    >
      <p className="text-xs text-muted-foreground">
        Tip: use Campaign Duplicate for a second angle, then edit concept B. Duplicate copies text only
        (not inventory/strategy/preapprove).
      </p>
      <div>
        <Label htmlFor="cab-name">Name</Label>
        <input
          id="cab-name"
          className="mt-1 w-full rounded-md border bg-background px-3 py-1.5 text-sm"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
      </div>
      <div className="relative z-20 grid gap-4 sm:grid-cols-2">
        <CampaignSearchPicker
          id="cab-a"
          label="Campaign A"
          campaigns={campaigns}
          value={campaignAId}
          disabledId={campaignBId}
          onChange={setCampaignAId}
        />
        <CampaignSearchPicker
          id="cab-b"
          label="Campaign B"
          campaigns={campaigns}
          value={campaignBId}
          disabledId={campaignAId}
          onChange={setCampaignBId}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label>Variant A subject</Label>
          <input
            className="w-full rounded-md border bg-background px-3 py-1.5 text-sm"
            value={subjectA}
            onChange={(e) => setSubjectA(e.target.value)}
            required
          />
          <Label>Variant A body</Label>
          <textarea
            className="min-h-[120px] w-full rounded-md border bg-background px-3 py-1.5 text-sm"
            value={bodyA}
            onChange={(e) => setBodyA(e.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label>Variant B subject</Label>
          <input
            className="w-full rounded-md border bg-background px-3 py-1.5 text-sm"
            value={subjectB}
            onChange={(e) => setSubjectB(e.target.value)}
            required
          />
          <Label>Variant B body</Label>
          <textarea
            className="min-h-[120px] w-full rounded-md border bg-background px-3 py-1.5 text-sm"
            value={bodyB}
            onChange={(e) => setBodyB(e.target.value)}
            required
          />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="cab-pct">Percent A</Label>
          <input
            id="cab-pct"
            type="number"
            min={0}
            max={100}
            className="mt-1 w-full rounded-md border bg-background px-3 py-1.5 text-sm"
            value={percentA}
            onChange={(e) => setPercentA(Number(e.target.value))}
          />
        </div>
        <div>
          <Label htmlFor="cab-holdout">Holdout %</Label>
          <input
            id="cab-holdout"
            type="number"
            min={0}
            max={100}
            className="mt-1 w-full rounded-md border bg-background px-3 py-1.5 text-sm"
            value={holdoutPct}
            onChange={(e) => setHoldoutPct(Number(e.target.value))}
          />
        </div>
      </div>
      <div>
        <AbAudiencePicker value={audience} onChange={setAudience} idPrefix="cab" />
        {missingNameCount > 0 && (
          <p
            className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
            data-testid="campaign-ab-firstname-warning"
          >
            {missingNameCount} recipient{missingNameCount === 1 ? "" : "s"} have no first name, but variants use{" "}
            {"{{nome}}"} / [Nome]. They will get “{FALLBACK_FIRST_NAME}”.
          </p>
        )}
      </div>
      {created && (
        <AbSkippedSummary
          skipped={created.skipped}
          count={created.count}
          openHref={`/campaigns/ab/${created.id}`}
          onOpen={() => {
            router.push(`/campaigns/ab/${created.id}`);
            router.refresh();
          }}
        />
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={saving || created !== null} data-testid="campaign-ab-create-submit">
        {saving ? "Creating…" : "Create Campaign A/B test"}
      </Button>
    </form>
  );
}
