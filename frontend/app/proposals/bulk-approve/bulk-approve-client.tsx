"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { CheckCircle2, ExternalLink, Loader2, ImageIcon, FileText, Trash2 } from "lucide-react";
import {
  jobNeedsBulkReview,
  resolveJobImageUrl,
  resolveJobStatusDisplay,
  resolveProposalImageLabel,
  type ImageJobRow,
} from "@/lib/proposals/proposal-images";

type JobRow = ImageJobRow & { proposal_id?: string | null };

type DraftProposal = {
  id: string;
  title: string;
  status: string;
  companies?: { company_name: string } | null;
};

export function BulkApproveClient({
  initialJobs,
  draftProposals,
}: {
  initialJobs: JobRow[];
  draftProposals: DraftProposal[];
}) {
  const [jobs, setJobs] = useState(initialJobs);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const pending = jobs.filter(jobNeedsBulkReview);
  const deadJobs = jobs.filter(
    (j) =>
      (j.status === "pending_approval" || j.status === "approved") &&
      !resolveJobImageUrl(j)
  );
  const stuck = jobs.filter((j) => j.status === "generating");

  async function resetStuck() {
    if (stuck.length === 0) return;
    setLoading(true);
    try {
      for (const j of stuck) {
        await fetch("/api/image-generation", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ job_id: j.id, action: "reset_stuck" }),
        });
      }
      setJobs((prev) =>
        prev.map((j) =>
          j.status === "generating" ? { ...j, status: "pending_approval" as const } : j
        )
      );
      setMsg(`${stuck.length} job(s) resetado(s).`);
    } finally {
      setLoading(false);
    }
  }

  async function cleanupDead() {
    if (deadJobs.length === 0) return;
    setLoading(true);
    try {
      const ids = deadJobs.map((j) => j.id);
      await fetch("/api/image-generation", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cleanup_dead", job_ids: ids }),
      });
      setJobs((prev) => prev.filter((j) => !ids.includes(j.id)));
      setMsg(`${ids.length} job(s) sem imagem removido(s).`);
    } catch {
      setMsg("Erro ao limpar jobs.");
    } finally {
      setLoading(false);
    }
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  function selectAll() {
    setSelected(new Set(pending.map((j) => j.id)));
  }

  function clearSelection() {
    setSelected(new Set());
  }

  async function bulkApprove() {
    const ids = Array.from(selected).filter((id) => {
      const job = jobs.find((j) => j.id === id);
      return job && jobNeedsBulkReview(job);
    });
    if (ids.length === 0) return;
    setLoading(true);
    setMsg(null);
    try {
      const res = await fetch("/api/image-generation", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "bulk_approve",
          job_ids: ids,
          approved_by: "bulk_ui",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed");
      const now = new Date().toISOString();
      setJobs((prev) =>
        prev.map((j) =>
          ids.includes(j.id)
            ? {
                ...j,
                status: "completed",
                approved_at: now,
                approved_by: "bulk_ui",
              }
            : j
        )
      );
      setSelected(new Set());
      setMsg(`${data.count ?? ids.length} imagem(ns) aprovada(s).`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Erro");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-8 max-w-5xl">
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-5 w-5 text-green-700" />
            <h2 className="font-semibold text-slate-900">Imagens pendentes</h2>
            <span className="text-xs bg-slate-100 px-2 py-0.5 rounded-full">{pending.length}</span>
          </div>
          <div className="flex gap-2">
            {stuck.length > 0 && (
              <Button type="button" variant="outline" size="sm" onClick={resetStuck} disabled={loading} className="text-amber-700 border-amber-200">
                Resetar {stuck.length} travado(s)
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" onClick={selectAll}>
              Selecionar todas
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={clearSelection} disabled={selected.size === 0}>
              Limpar seleção
            </Button>
            <Button
              type="button"
              size="sm"
              className="bg-green-600 hover:bg-green-700"
              disabled={loading || selected.size === 0}
              onClick={bulkApprove}
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Aprovar selecionadas ({selected.size})
            </Button>
          </div>
        </div>
        {msg && <p className="text-xs text-green-700 mb-3">{msg}</p>}

        <div className="space-y-3 max-h-[480px] overflow-y-auto">
          {pending.length === 0 ? (
            <p className="text-sm text-slate-500">Nenhuma imagem pendente com thumbnail.</p>
          ) : (
            pending.map((job) => {
              const url = resolveJobImageUrl(job);
              const company = job.proposal_id ? `Proposta ${job.proposal_id.slice(0, 8)}…` : "—";
              const statusDisplay = resolveJobStatusDisplay(job.status, job.approved_at);
              return (
                <label
                  key={job.id}
                  className="flex gap-3 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selected.has(job.id)}
                    onChange={() => toggle(job.id)}
                    className="mt-1"
                  />
                  {url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={url} alt="" className="w-20 h-14 object-cover rounded border" />
                  ) : (
                    <div className="w-20 h-14 bg-slate-100 rounded flex items-center justify-center text-xs text-slate-400">
                      Sem img
                    </div>
                  )}
                  <div className="flex-1 min-w-0 text-xs">
                    <div className="font-semibold text-slate-800">{company}</div>
                    <div className="text-slate-500 truncate">
                      {resolveProposalImageLabel(job)}
                    </div>
                    {job.proposal_id && (
                      <Link
                        href={`/proposals/${job.proposal_id}`}
                        className="text-indigo-600 hover:underline inline-flex items-center gap-1 mt-1"
                      >
                        Ver proposta <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}
                  </div>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded h-fit font-medium ${statusDisplay.className}`}
                  >
                    {statusDisplay.label}
                  </span>
                </label>
              );
            })
          )}
        </div>

        {deadJobs.length > 0 && (
          <div className="mt-4 pt-4 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <p className="text-xs text-slate-500">
                {deadJobs.length} job(s) sem imagem gerada (geração falhou ou nunca completou)
              </p>
              <Button type="button" variant="outline" size="sm" onClick={cleanupDead} disabled={loading} className="text-red-600 border-red-200 hover:bg-red-50 gap-1">
                <Trash2 className="h-3 w-3" /> Limpar {deadJobs.length} morto(s)
              </Button>
            </div>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-2 mb-3">
          <FileText className="h-5 w-5 text-slate-600" />
          <h2 className="font-semibold text-slate-900">Propostas em revisão</h2>
        </div>
        <p className="text-xs text-slate-500 mb-3">
          Geradas em lote via{" "}
          <Link href="/campaigns/bulk" className="text-indigo-600 hover:underline">
            Bulk Campaigns
          </Link>
          — personalize e publique por empresa.
        </p>
        <ul className="space-y-2">
          {draftProposals.map((p) => (
            <li key={p.id} className="flex items-center justify-between text-sm border-b border-slate-100 pb-2">
              <span>
                <span className="font-medium">{p.companies?.company_name}</span>
                <span className="text-slate-400"> · {p.title}</span>
              </span>
              <Link
                href={`/proposals/${p.id}/view`}
                className="text-xs text-indigo-600 hover:underline"
              >
                Editar / visualizar
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
