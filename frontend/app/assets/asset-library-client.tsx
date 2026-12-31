"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import { Search, Filter, Archive, CheckCircle, XCircle, Clock, ImageIcon, Loader2, Tag, Link2, Megaphone } from "lucide-react";
import { resolveJobImageUrl } from "@/lib/proposals/proposal-images";

export type Asset = {
  id: string; job_type: string; status: string; prompt: string;
  output_urls?: Array<{ url?: string; index?: number }>; selected_url?: string | null;
  proposal_id?: string; company_id?: string; campaign_id?: string;
  created_at: string;
};

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: React.ElementType }> = {
  completed: { label: "Approved", color: "text-green-600 bg-green-50 dark:bg-green-900/30", icon: CheckCircle },
  pending_approval: { label: "Pending", color: "text-amber-600 bg-amber-50 dark:bg-amber-900/30", icon: Clock },
  approved: { label: "Approved", color: "text-green-600 bg-green-50 dark:bg-green-900/30", icon: CheckCircle },
  rejected: { label: "Rejected", color: "text-red-600 bg-red-50 dark:bg-red-900/30", icon: XCircle },
  archived: { label: "Archived", color: "text-muted-foreground bg-muted", icon: Archive },
  generating: { label: "Generating", color: "text-blue-600 bg-blue-50 dark:bg-blue-900/30", icon: Loader2 },
  failed: { label: "Failed", color: "text-red-600 bg-red-50 dark:bg-red-900/30", icon: XCircle },
};

export function AssetLibraryClient({ assets, proposals, companies, campaigns, loadError = null, totalCount = null }: {
  assets: Asset[];
  proposals: Array<{ id: string; title: string }>;
  companies: Array<{ id: string; company_name: string }>;
  campaigns: Array<{ id: string; title: string; company_id: string | null }>;
  loadError?: string | null;
  /** all images in the library; the filters below only look at the ones loaded on this page */
  totalCount?: number | null;
}) {
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterCompany, setFilterCompany] = useState("all");
  const [filterCampaign, setFilterCampaign] = useState("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [updating, setUpdating] = useState<string | null>(null);
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [preview, setPreview] = useState<Asset | null>(null);
  const previewTriggerRef = useRef<HTMLButtonElement | null>(null);
  const previewCloseRef = useRef<HTMLButtonElement | null>(null);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  const filtered = useMemo(() => {
    return assets.filter(a => {
      const matchesSearch = !search || a.prompt?.toLowerCase().includes(search.toLowerCase()) || a.job_type?.includes(search.toLowerCase());
      const matchesStatus = filterStatus === "all" || a.status === filterStatus;
      const matchesCompany = filterCompany === "all" || a.company_id === filterCompany;
      const matchesCampaign = filterCampaign === "all" || a.campaign_id === filterCampaign;
      return matchesSearch && matchesStatus && matchesCompany && matchesCampaign;
    });
  }, [assets, search, filterStatus, filterCompany, filterCampaign]);

  function openPreview(asset: Asset, trigger: HTMLButtonElement) {
    previewTriggerRef.current = trigger;
    setPreview(asset);
  }

  function closePreview() {
    setPreview(null);
    const trigger = previewTriggerRef.current;
    previewTriggerRef.current = null;
    requestAnimationFrame(() => trigger?.focus());
  }

  useEffect(() => {
    if (!preview) return;
    previewCloseRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Tab") {
        event.preventDefault();
        previewCloseRef.current?.focus();
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setPreview(null);
        const trigger = previewTriggerRef.current;
        previewTriggerRef.current = null;
        requestAnimationFrame(() => trigger?.focus());
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [preview]);

  function toggleSelect(id: string) {
    setSelected(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  }

  function selectAll() { setSelected(filtered.map(a => a.id)); }
  function clearSelection() { setSelected([]); }

  async function bulkAction(action: "approved" | "archived" | "rejected") {
    setBulkUpdating(true);
    try {
      const results = await Promise.all(selected.map(id =>
        fetch("/api/assets", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, status: action }) })
      ));
      if (results.some((res) => !res.ok)) {
        toast({ variant: "destructive", title: "Could not update these assets" });
        return;
      }
      toast({ variant: "success", title: `${selected.length} assets ${action}` });
      clearSelection();
      setTimeout(() => window.location.reload(), 800);
    } catch {
      toast({ variant: "destructive", title: "Could not update these assets" });
    } finally { setBulkUpdating(false); }
  }

  async function updateAsset(id: string, updates: Record<string, unknown>) {
    setUpdating(id);
    try {
      const res = await fetch("/api/assets", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, ...updates }) });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: unknown };
        toast({
          variant: "destructive",
          title: typeof body.error === "string" ? body.error : "Could not update this asset",
        });
        return;
      }
      toast({ variant: "success", title: "Updated" });
      setTimeout(() => window.location.reload(), 800);
    } catch {
      toast({ variant: "destructive", title: "Could not update this asset" });
    } finally { setUpdating(null); }
  }

  const companyName = (id?: string) => companies.find(c => c.id === id)?.company_name ?? "—";
  const campaignTitle = (id?: string) => campaigns.find(c => c.id === id)?.title ?? "—";
  const proposalTitle = (id?: string) => {
    const p = proposals.find(p => p.id === id);
    return p ? p.title.slice(0, 30) + (p.title.length > 30 ? "…" : "") : "—";
  };

  async function assignCampaign(assetId: string, campaignId: string) {
    setUpdating(assetId);
    try {
      await fetch("/api/assets", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: assetId, related_campaign_id: campaignId }),
      });
      toast({ variant: "success", title: campaignId ? "Assigned to campaign" : "Removed from campaign" });
      setTimeout(() => window.location.reload(), 800);
    } finally { setUpdating(null); }
  }

  const statusList = ["all", "completed", "pending_approval", "generating", "rejected", "archived"];
  // Unique companies with assets
  const assetCompanies = useMemo(() => {
    const ids = new Set(assets.map(a => a.company_id).filter(Boolean));
    return companies.filter(c => ids.has(c.id));
  }, [assets, companies]);
  const assetCampaigns = useMemo(() => {
    const ids = new Set(assets.map(a => a.campaign_id).filter(Boolean));
    return campaigns.filter(c => ids.has(c.id));
  }, [assets, campaigns]);
  // Campaigns to offer for a given asset: prefer the ones belonging to the
  // same company (campaigns are company-scoped) so the dropdown stays short,
  // but fall back to all campaigns when the asset has no company set.
  function campaignOptionsFor(asset: Asset) {
    if (!asset.company_id) return campaigns;
    const scoped = campaigns.filter(c => c.company_id === asset.company_id);
    return scoped.length > 0 ? scoped : campaigns;
  }

  return (
    <div className="space-y-4">
      {totalCount !== null && totalCount > assets.length && (
      <p className="text-xs text-muted-foreground">Search and filters look only at the {assets.length} images on this page (of {totalCount} in the library). Use the page buttons below to reach the others.</p>
    )}
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search assets…" aria-label="Search assets" className="pl-8 pr-3 py-1.5 w-full rounded-lg border bg-card text-sm outline-none focus:ring-2 ring-primary/30" />
        </div>
        <div className="flex gap-1 flex-wrap">
          {statusList.map(s => {
            const cfg = STATUS_CONFIG[s];
            return (
              <button key={s} onClick={() => setFilterStatus(s)}
                className={`px-3 py-1 rounded-full text-xs border transition-colors capitalize ${filterStatus === s ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-accent border-border"}`}>
                {cfg?.label ?? s}
              </button>
            );
          })}
        </div>
        {assetCompanies.length > 0 && (
          <select value={filterCompany} onChange={e => setFilterCompany(e.target.value)} aria-label="Filter by company" className="text-xs border rounded-lg px-2 py-1.5 bg-card">
            <option value="all">All Companies</option>
            {assetCompanies.map(c => <option key={c.id} value={c.id}>{c.company_name}</option>)}
          </select>
        )}
        {assetCampaigns.length > 0 && (
          <select value={filterCampaign} onChange={e => setFilterCampaign(e.target.value)} aria-label="Filter by campaign" className="text-xs border rounded-lg px-2 py-1.5 bg-card">
            <option value="all">All Campaigns</option>
            {assetCampaigns.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        )}
        <div className="flex gap-1 ml-auto">
          <button type="button" onClick={() => setViewMode("grid")} className={`p-1.5 rounded border ${viewMode === "grid" ? "bg-primary/10 border-primary/40" : "bg-card border-border"}`} aria-label="Grid view">
            <Filter className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Bulk actions */}
      {selected.length > 0 && (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-primary/5 border border-primary/20">
          <span className="text-xs font-medium">{selected.length} selected</span>
          <Button size="sm" variant="outline" className="h-7 text-xs gap-1 text-green-600 border-green-300" onClick={() => bulkAction("approved")} disabled={bulkUpdating}>
            <CheckCircle className="h-3 w-3" /> Approve All
          </Button>
          <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => bulkAction("archived")} disabled={bulkUpdating}>
            <Archive className="h-3 w-3" /> Archive All
          </Button>
          <Button size="sm" variant="ghost" className="h-7 text-xs ml-auto" onClick={clearSelection}>Cancel</Button>
        </div>
      )}
      {filtered.length > 0 && selected.length === 0 && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>{filtered.length} assets</span>
          <button onClick={selectAll} className="text-primary hover:underline">Select all</button>
        </div>
      )}

      {/* Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {filtered.map(asset => {
          const cfg = STATUS_CONFIG[asset.status] ?? STATUS_CONFIG.pending_approval;
          const StatusIcon = cfg.icon;
          const isSelected = selected.includes(asset.id);
          const imgUrl = resolveJobImageUrl(asset);
          return (
            <div key={asset.id} className={`rounded-xl border bg-card overflow-hidden group hover:shadow-md transition-all ${isSelected ? "ring-2 ring-primary border-primary" : ""}`}>
              {/* Preview — the image is a button; the checkbox stays a separate control. */}
              <div className="aspect-video bg-muted relative overflow-hidden">
                <button type="button" className="absolute inset-0 cursor-pointer" onClick={(event) => openPreview(asset, event.currentTarget)} aria-label={`Preview ${asset.prompt?.slice(0, 80) || "asset"}`}>
                  {imgUrl ? (
                    <img src={imgUrl} alt="" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                  ) : (
                    <span className="flex items-center justify-center h-full text-muted-foreground">
                      <ImageIcon className="h-8 w-8 opacity-30" aria-hidden="true" />
                    </span>
                  )}
                </button>
                <div className={`pointer-events-none absolute top-2 right-2 flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium ${cfg.color}`}>
                  <StatusIcon className="h-2.5 w-2.5" />
                  {cfg.label}
                </div>
                <div className="absolute top-2 left-2 z-10">
                  <input type="checkbox" checked={isSelected} onChange={() => toggleSelect(asset.id)}
                    aria-label={`Select ${asset.prompt?.slice(0, 40) || "asset"}`}
                    className="h-3.5 w-3.5 rounded border border-white/80 bg-white/30 cursor-pointer" />
                </div>
              </div>

              {/* Info */}
              <div className="p-3 space-y-2">
                <div lang="pt-BR" className="text-xs font-medium line-clamp-2">{asset.prompt ?? "No prompt"}</div>
                <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                  <Tag className="h-2.5 w-2.5" />
                  <span className="capitalize">{asset.job_type?.replace(/_/g, " ")}</span>
                  {asset.company_id && <><span>·</span><Link2 className="h-2.5 w-2.5" /><span className="truncate">{companyName(asset.company_id)}</span></>}
                </div>
                {asset.campaign_id && (
                  <div className="flex items-center gap-1 text-[10px] text-primary">
                    <Megaphone className="h-2.5 w-2.5" />
                    <span className="truncate">{campaignTitle(asset.campaign_id)}</span>
                  </div>
                )}
                <select
                  value={asset.campaign_id ?? ""}
                  onChange={e => assignCampaign(asset.id, e.target.value)}
                  onClick={e => e.stopPropagation()}
                  disabled={updating === asset.id}
                  aria-label="Assign to campaign"
                  className="w-full text-[10px] border rounded px-1.5 py-1 bg-card"
                >
                  <option value="">Assign to campaign…</option>
                  {campaignOptionsFor(asset).map(c => (
                    <option key={c.id} value={c.id}>{c.title}</option>
                  ))}
                </select>
                <div lang="pt-BR" className="text-[10px] text-muted-foreground">{new Date(asset.created_at).toLocaleDateString("pt-BR")}</div>

                {/* Actions */}
                <div className="flex gap-1 pt-1">
                  {asset.status === "pending_approval" && (
                    <Button size="sm" variant="outline" className="h-6 px-2 text-[10px] gap-1 text-green-600 border-green-200" onClick={() => updateAsset(asset.id, { status: "approved" })} disabled={updating === asset.id}>
                      <CheckCircle className="h-2.5 w-2.5" /> Approve
                    </Button>
                  )}
                  {asset.status !== "archived" && (
                    <Button size="sm" variant="ghost" className="h-6 px-2 text-[10px]" aria-label="Archive" onClick={() => updateAsset(asset.id, { status: "archived" })} disabled={updating === asset.id}>
                      <Archive className="h-2.5 w-2.5" />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {loadError ? (
        <div role="alert" className="text-center py-16">
          <p className="text-sm text-destructive">Couldn&apos;t load assets</p>
          <p className="mt-1 text-sm text-muted-foreground">{loadError}</p>
        </div>
      ) : filtered.length === 0 && (
        <div className="text-center py-16 text-muted-foreground">
          <ImageIcon className="h-12 w-12 mx-auto mb-3 opacity-20" aria-hidden="true" />
          <p className="text-sm">No assets found.</p>
          <Button size="sm" variant="outline" className="mt-3" asChild>
            <a href="/media-generation">Create first asset →</a>
          </Button>
        </div>
      )}

      {/* Preview modal */}
      {preview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={preview.prompt?.slice(0, 80) || "Asset preview"}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={closePreview}
        >
          <div className="bg-card rounded-2xl overflow-hidden max-w-2xl w-full shadow-2xl" onClick={e => e.stopPropagation()}>
            {resolveJobImageUrl(preview) ? <img src={resolveJobImageUrl(preview)!} alt="" className="w-full" /> : <div className="aspect-video bg-muted flex items-center justify-center"><ImageIcon className="h-16 w-16 opacity-20" aria-hidden="true" /></div>}
            <div className="p-4 space-y-2">
              <p className="text-sm">{preview.prompt}</p>
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="capitalize">{preview.job_type?.replace(/_/g, " ")}</span>
                <Button ref={previewCloseRef} size="sm" variant="outline" onClick={closePreview}>Close</Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
