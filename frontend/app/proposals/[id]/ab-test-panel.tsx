"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  FlaskConical, X, Eye, AlertCircle, CheckCircle2, Users, MessageSquare, ExternalLink,
} from "lucide-react";
import type { ProposalAbTestConfig } from "@/lib/proposals/ab-test";
import type { ProposalAbMetrics } from "@/lib/proposals/engagement";

type AbElement = ProposalAbTestConfig["element"];

const ELEMENT_LABELS: Record<string, string> = {
  hero_text: "Hero Text (main headline)",
  cta_text: "CTA Button Text",
  package_layout: "Package Layout (list vs cards — tracking only)",
};

export function ABTestPanel({
  proposalId,
  initialConfig,
  initialMetrics,
}: {
  proposalId: string;
  initialConfig: ProposalAbTestConfig | null;
  initialMetrics: ProposalAbMetrics;
}) {
  const router = useRouter();
  const [config, setConfig] = useState<ProposalAbTestConfig | null>(initialConfig);
  const [metrics, setMetrics] = useState(initialMetrics);
  const [showModal, setShowModal] = useState(false);
  const [element, setElement] = useState<AbElement>("hero_text");
  const [variantA, setVariantA] = useState("");
  const [variantB, setVariantB] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const totalViews = metrics.views.A + metrics.views.B;

  async function refresh() {
    router.refresh();
  }

  async function saveABTest() {
    if (!variantA.trim() || !variantB.trim()) {
      setError("Both Variant A and Variant B are required.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/proposals/${proposalId}/ab-test`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          element,
          variant_a: variantA.trim(),
          variant_b: variantB.trim(),
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error ?? "Save failed");
      setConfig(j.data as ProposalAbTestConfig);
      setShowModal(false);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function postAction(action: "pick-winner" | "archive" | "reset", winner?: "A" | "B") {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/proposals/${proposalId}/ab-test`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, ...(winner ? { winner } : {}) }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error ?? "Action failed");
      setConfig(j.data as ProposalAbTestConfig);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setSaving(false);
    }
  }

  async function removeTest() {
    if (!confirm("Remove A/B test configuration?")) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/proposals/${proposalId}/ab-test`, { method: "DELETE" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error ?? "Remove failed");
      setConfig(null);
      setMetrics({
        views: { A: 0, B: 0 },
        unique_visitors: { A: 0, B: 0 },
        interests: { A: 0, B: 0 },
        leading: { leading: null, reason: "not_enough_data" },
      });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Remove failed");
    } finally {
      setSaving(false);
    }
  }

  function openModal() {
    if (config) {
      setElement(config.element);
      setVariantA(config.variant_a);
      setVariantB(config.variant_b);
    } else {
      setElement("hero_text");
      setVariantA("");
      setVariantB("");
    }
    setError(null);
    setShowModal(true);
  }

  const status = config?.status ?? "running";
  const badge =
    status === "archived"
      ? "Archived"
      : status === "winner_selected"
        ? `Winner ${config?.winner}`
        : "Running";

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <FlaskConical className="h-4 w-4 text-indigo-500" /> A/B Test
          {config && (
            <Badge className="ml-auto text-xs bg-indigo-100 text-indigo-700 border-indigo-200">
              {badge}
            </Badge>
          )}
        </CardTitle>
        <CardDescription className="text-xs">
          Test hero or CTA copy on the landing page. Use Preview A / B to inspect variants before or after approval without counting views.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
            <AlertCircle className="h-3.5 w-3.5 flex-shrink-0" />
            {error}
          </div>
        )}

        {!config ? (
          <div className="rounded-lg border border-dashed border-indigo-200 bg-indigo-50 p-4 text-center space-y-2">
            <FlaskConical className="h-6 w-6 text-indigo-400 mx-auto" />
            <p className="text-sm text-muted-foreground">No A/B test configured yet.</p>
            <Button size="sm" variant="outline" onClick={openModal} className="gap-1.5">
              <FlaskConical className="h-3.5 w-3.5" /> Create A/B Test
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-lg border p-3 bg-slate-50 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Testing: {ELEMENT_LABELS[config.element]}</span>
                <button type="button" onClick={openModal} className="text-xs text-primary hover:underline">
                  Edit
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-md border p-2 bg-white">
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <p className="text-[10px] font-semibold text-muted-foreground uppercase">Variant A</p>
                    <Link
                      href={`/proposals/${proposalId}/view?v=A`}
                      target="_blank"
                      data-testid="proposal-ab-preview-A"
                      className="inline-flex items-center gap-0.5 text-[10px] font-medium text-primary hover:underline"
                    >
                      Preview A <ExternalLink className="h-2.5 w-2.5" />
                    </Link>
                  </div>
                  <p className="text-xs">{config.variant_a}</p>
                </div>
                <div className="rounded-md border p-2 bg-indigo-50 border-indigo-200">
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <p className="text-[10px] font-semibold text-indigo-600 uppercase">Variant B</p>
                    <Link
                      href={`/proposals/${proposalId}/view?v=B`}
                      target="_blank"
                      data-testid="proposal-ab-preview-B"
                      className="inline-flex items-center gap-0.5 text-[10px] font-medium text-indigo-700 hover:underline"
                    >
                      Preview B <ExternalLink className="h-2.5 w-2.5" />
                    </Link>
                  </div>
                  <p className="text-xs">{config.variant_b}</p>
                </div>
              </div>
              {status === "winner_selected" && config.winner && (
                <p className="text-xs text-green-800 bg-green-50 border border-green-200 rounded-md px-2 py-1.5">
                  Serving winner {config.winner} on the share link.
                </p>
              )}
              {status === "archived" && (
                <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-2 py-1.5">
                  Archived: share page shows original proposal text and records no variant.
                </p>
              )}
            </div>

            <div>
              <p className="text-xs font-semibold mb-2">Results</p>
              {totalViews === 0 ? (
                <p className="text-xs text-muted-foreground rounded-lg border border-dashed px-3 py-4 text-center">
                  No data yet
                </p>
              ) : (
                <div className="rounded-lg border overflow-hidden">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-muted border-b">
                        <th className="text-left px-3 py-2 font-medium">Variant</th>
                        <th className="text-center px-3 py-2 font-medium">
                          <span className="flex items-center gap-1 justify-center">
                            <Eye className="h-3 w-3" /> Views
                          </span>
                        </th>
                        <th className="text-center px-3 py-2 font-medium">
                          <span className="flex items-center gap-1 justify-center">
                            <Users className="h-3 w-3" /> Unique
                          </span>
                        </th>
                        <th className="text-center px-3 py-2 font-medium">
                          <span className="flex items-center gap-1 justify-center">
                            <MessageSquare className="h-3 w-3" /> Interests
                          </span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(["A", "B"] as const).map((v) => (
                        <tr key={v} className="border-b last:border-0">
                          <td className="px-3 py-2 font-semibold">Variant {v}</td>
                          <td className="px-3 py-2 text-center">{metrics.views[v]}</td>
                          <td className="px-3 py-2 text-center">{metrics.unique_visitors[v]}</td>
                          <td className="px-3 py-2 text-center">{metrics.interests[v]}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="mt-2 text-xs text-muted-foreground">
                {metrics.leading.reason === "not_enough_data"
                  ? "Not enough data yet (need 20 unique visitors per variant). Most single-company proposals never reach this."
                  : metrics.leading.reason === "tie"
                    ? "Leading: tie on interest submissions."
                    : `Leading: ${metrics.leading.leading} (interest submissions).`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={openModal} className="gap-1.5" disabled={saving}>
                <FlaskConical className="h-3.5 w-3.5" /> Edit Test
              </Button>
              {status === "running" && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={saving}
                    onClick={() => {
                      if (confirm("Pick A as winner? Share link will serve A.")) void postAction("pick-winner", "A");
                    }}
                  >
                    Pick A
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={saving}
                    onClick={() => {
                      if (confirm("Pick B as winner? Share link will serve B.")) void postAction("pick-winner", "B");
                    }}
                  >
                    Pick B
                  </Button>
                </>
              )}
              {status !== "archived" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={saving}
                  onClick={() => {
                    if (confirm("Archive this test? Share page shows original text and stops recording variants.")) {
                      void postAction("archive");
                    }
                  }}
                >
                  Archive
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={saving}
                onClick={() => {
                  if (confirm("Reset test window? Clears winner/archive and starts a new metrics window.")) {
                    void postAction("reset");
                  }
                }}
              >
                Reset
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-red-600 hover:text-red-700 hover:bg-red-50"
                disabled={saving}
                onClick={() => void removeTest()}
              >
                Remove Test
              </Button>
            </div>
          </div>
        )}
      </CardContent>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-2xl border w-full max-w-md mx-4 p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold flex items-center gap-2">
                <FlaskConical className="h-4 w-4 text-indigo-500" /> Configure A/B Test
              </h3>
              <button type="button" onClick={() => setShowModal(false)} className="text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-muted-foreground">
              Saving changes to element or texts restarts the test (new metrics window).
            </p>

            <div className="space-y-1.5">
              <Label className="text-xs">Element to Test</Label>
              <select
                value={element}
                onChange={(e) => setElement(e.target.value as AbElement)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none"
              >
                {Object.entries(ELEMENT_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Variant A</Label>
              {element === "package_layout" ? (
                <select
                  value={variantA}
                  onChange={(e) => setVariantA(e.target.value)}
                  className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none"
                >
                  <option value="">Select layout</option>
                  <option value="list">List view</option>
                  <option value="cards">Card grid</option>
                </select>
              ) : (
                <Textarea
                  value={variantA}
                  onChange={(e) => setVariantA(e.target.value)}
                  rows={2}
                  placeholder="Variant A text…"
                />
              )}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Variant B</Label>
              {element === "package_layout" ? (
                <select
                  value={variantB}
                  onChange={(e) => setVariantB(e.target.value)}
                  className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none"
                >
                  <option value="">Select layout</option>
                  <option value="list">List view</option>
                  <option value="cards">Card grid</option>
                </select>
              ) : (
                <Textarea
                  value={variantB}
                  onChange={(e) => setVariantB(e.target.value)}
                  rows={2}
                  placeholder="Variant B text…"
                />
              )}
            </div>

            <div className="flex items-center gap-2 pt-1">
              <Button size="sm" onClick={() => void saveABTest()} disabled={saving} className="flex-1 gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {saving ? "Saving…" : "Save A/B Test"}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setShowModal(false)}>
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
