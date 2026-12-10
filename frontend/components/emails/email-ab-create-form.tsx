"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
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

export function EmailAbCreateForm() {
  const router = useRouter();
  const [name, setName] = useState("");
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

  const needsMerge =
    textNeedsFirstNameMerge(subjectA + bodyA + subjectB + bodyB);
  const missingNameCount = needsMerge ? missingFirstNames(audience) : 0;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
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
          kind: "email",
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
      router.push(`/emails/ab/${json.data.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-lg border bg-card p-4" data-testid="email-ab-create-form">
      <div>
        <Label htmlFor="ab-name">Name</Label>
        <input
          id="ab-name"
          className="mt-1 w-full rounded-md border bg-background px-3 py-1.5 text-sm"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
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
          <Label>Variant A body (HTML or text)</Label>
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
          <Label>Variant B body (HTML or text)</Label>
          <textarea
            className="min-h-[120px] w-full rounded-md border bg-background px-3 py-1.5 text-sm"
            value={bodyB}
            onChange={(e) => setBodyB(e.target.value)}
            required
          />
        </div>
      </div>
      <div className="flex flex-wrap gap-4">
        <div>
          <Label htmlFor="pct-a">% A (of test wave)</Label>
          <input
            id="pct-a"
            type="number"
            min={0}
            max={100}
            className="mt-1 w-24 rounded-md border bg-background px-3 py-1.5 text-sm"
            value={percentA}
            onChange={(e) => setPercentA(Number(e.target.value))}
          />
        </div>
        <div>
          <Label htmlFor="holdout">Holdout %</Label>
          <input
            id="holdout"
            type="number"
            min={0}
            max={100}
            className="mt-1 w-24 rounded-md border bg-background px-3 py-1.5 text-sm"
            value={holdoutPct}
            onChange={(e) => setHoldoutPct(Number(e.target.value))}
          />
        </div>
      </div>
      <AbAudiencePicker value={audience} onChange={setAudience} idPrefix="ab" />
      {missingNameCount > 0 && (
        <p
          className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
          data-testid="email-ab-firstname-warning"
        >
          {missingNameCount} recipient{missingNameCount === 1 ? "" : "s"} have no first name, but variants use{" "}
          {"{{nome}}"} / [Nome]. They will get “{FALLBACK_FIRST_NAME}”.
        </p>
      )}
      {created && (
        <AbSkippedSummary
          skipped={created.skipped}
          count={created.count}
          openHref={`/emails/ab/${created.id}`}
          onOpen={() => {
            router.push(`/emails/ab/${created.id}`);
            router.refresh();
          }}
        />
      )}
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" disabled={saving || created !== null} data-testid="email-ab-create-submit">
        {saving ? "Creating…" : "Create A/B test"}
      </Button>
    </form>
  );
}
