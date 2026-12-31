"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useToast } from "@/components/ui/toaster";
import { effectiveAvailability, resolveRate, resolveUnit } from "@/lib/inventory/availability";
import { QuickBriefPanel, type GenerateAttempt } from "@/components/briefs/quick-brief-panel";
import {
  Check, ChevronRight, ChevronLeft, Sparkles, Building2,
  Package, Brain, Zap, FileText, Users, Globe, MapPin,
  TrendingUp, Heart, Repeat2, Loader2, Star, Pencil,
  Landmark, LayoutGrid, X,
} from "lucide-react";

// ── Types ─────────────────────────────────────────────────────────────────
type Company = {
  id: string; company_name: string; industry: string | null;
  segment: string | null; business_type: string | null; company_size: string | null;
  website: string | null; logo_url: string | null; notes: string | null;
  contact_name: string | null; contact_email: string | null;
};
type Campaign = { id: string; title: string; summary: string | null; status: string; company_id?: string | null };
const MAX_AUTO_COUNTERPARTS = 3;
type MatchOption = { id: string; opponent: string; match_date: string };
type ProposalType = "sponsorship" | "barter" | "lei_de_incentivo" | "mixed" | "esg_community" | "local_business" | "national_brand" | "nil_creator" | "grant_esg" | "exhibitor_package";
type BarterSplitTemplateKey = "full_barter" | "25_75" | "50_50" | "75_25";
type Component = { id: string; name: string; category: string; type: string; icon: React.ElementType; price?: string };
type Strategy = { key: string; label: string; description: string; icon: React.ElementType; color: string };

// ── Step definitions ───────────────────────────────────────────────────────
const STEPS = [
  { n: 1, label: "Proposal Type" },
  { n: 2, label: "Select Company" },
  { n: 3, label: "Components" },
  { n: 4, label: "Strategy" },
  { n: 5, label: "Generate" },
  { n: 6, label: "Review" },
];

// ── Proposal types ─────────────────────────────────────────────────────────
// Found in the 2026-09-23 UX audit: these 10 types used to render as one
// flat, ungrouped list mixing three different taxonomies (deal structure,
// client scale, use case) — and three of them (lei_de_incentivo,
// esg_community, grant_esg) all referenced ESG/CSR/community language with
// near-identical one-line descriptions, making them hard to tell apart.
// Grouped into the 3 clusters the audit suggested, with each ESG-flavored
// option's description rewritten to name who it's actually for.
const PROPOSAL_CLUSTERS = ["Cash Sponsorship", "Non-Cash / Hybrid", "Social Impact & Grants"] as const;
const PROPOSAL_TYPES: Array<{ type: ProposalType; label: string; description: string; icon: React.ElementType; color: string; cluster: typeof PROPOSAL_CLUSTERS[number] }> = [
  { type: "sponsorship", label: "Sponsorship", description: "Traditional sponsor package — jersey, LED boards, digital, VIP, press", icon: Star, color: "blue", cluster: "Cash Sponsorship" },
  { type: "local_business", label: "Local Business", description: "Regional Curitiba/Paraná SME — high-visibility local activation", icon: MapPin, color: "orange", cluster: "Cash Sponsorship" },
  { type: "national_brand", label: "National Brand", description: "Large national brand — broadcast, digital, full stadium integration", icon: TrendingUp, color: "indigo", cluster: "Cash Sponsorship" },
  { type: "barter", label: "Barter / Goods", description: "Exchange goods/services instead of cash — negotiation-driven partnership", icon: Repeat2, color: "amber", cluster: "Non-Cash / Hybrid" },
  { type: "mixed", label: "Mixed Proposal", description: "Hybrid: cash sponsorship + barter + social impact combined", icon: Zap, color: "purple", cluster: "Non-Cash / Hybrid" },
  { type: "nil_creator", label: "NIL / Creator Deal", description: "Individual athlete, creator or influencer — image rights, content collabs, appearances", icon: Users, color: "pink", cluster: "Non-Cash / Hybrid" },
  { type: "exhibitor_package", label: "Exhibitor Package", description: "Conference/trade-show booth, speaking slot, and attendee access — not stadium exposure", icon: LayoutGrid, color: "cyan", cluster: "Non-Cash / Hybrid" },
  { type: "lei_de_incentivo", label: "Lei de Incentivo", description: "For sponsors using Brazil's sports tax-incentive law — the spend offsets taxes owed in exchange for a formal, government-registered project", icon: Heart, color: "green", cluster: "Social Impact & Grants" },
  { type: "esg_community", label: "ESG / Community", description: "For an ongoing CSR partnership funded directly by the sponsor — youth, environment, inclusion — no tax mechanism involved", icon: Heart, color: "emerald", cluster: "Social Impact & Grants" },
  { type: "grant_esg", label: "Grant / ESG Funding", description: "For a nonprofit/NGO seeking the club's platform and audience to solicit its own cause-marketing funding — not a sponsorship of the club", icon: Landmark, color: "teal", cluster: "Social Impact & Grants" },
];

// Found in the 2026-09-23 UX audit: this only covered 7 of the 20 distinct
// categories actually present in inventory_items — every other category
// (13 of them, including "led_board" itself) fell through to the raw DB
// string, which the CSS uppercase transform then rendered as e.g.
// "LED_BOARD" verbatim. Covers every real category value on file, plus a
// humanizing fallback for anything added later that isn't listed here yet.
const INVENTORY_CATEGORY_LABEL: Record<string, string> = {
  jersey: "Jersey", stadium: "Stadium / LED Boards", press: "Press & Events",
  hospitality: "VIP Hospitality", social: "Digital / Social Media",
  player: "Player Content", email: "Email & Newsletter",
  social_post: "Social Posts", banner: "Stadium Banners & Signage",
  stadium_branding: "Stadium Branding", youtube: "YouTube / Broadcast",
  led_board: "LED Perimeter Board", training_kit: "Training Kit",
  vip_area: "VIP Area", sponsored_content: "Sponsored Site Content",
  press_backdrop: "Press Backdrop", scoreboard: "Scoreboard",
  email_newsletter: "Email Newsletter", stories: "Stories",
  reels: "Reels", influencer: "Player / Influencer Content",
  // 2026-09-23: 3 items ("Ingressos Coxa Day/Run", "Ingressos por Show" —
  // event tickets) were miscategorized under led_board and have been moved
  // here, a category that didn't exist until this fix.
  tickets: "Event Tickets",
};

function humanizeCategory(cat: string | null | undefined): string {
  if (!cat) return "Other";
  return cat.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

// ── Inventory components ───────────────────────────────────────────────────
const INVENTORY_COMPONENTS: Component[] = [
  { id: "jersey_chest", name: "Jersey — Principal (Chest)", category: "jersey", type: "physical", icon: FileText, price: "R$80K–250K/mês" },
  { id: "jersey_sleeve", name: "Jersey — Sleeve", category: "jersey", type: "physical", icon: FileText, price: "R$25K–80K/mês" },
  { id: "led_board", name: "LED Perimeter Board", category: "led_board", type: "physical", icon: Zap, price: "R$20K–60K/jogo" },
  { id: "scoreboard", name: "Giant Scoreboard Ad", category: "scoreboard", type: "physical", icon: TrendingUp, price: "R$8K–25K/jogo" },
  { id: "press_backdrop", name: "Press Backdrop / Flash Zone", category: "press_backdrop", type: "physical", icon: Users, price: "R$5K–20K/mês" },
  { id: "vip_hospitality", name: "VIP Hospitality Zone", category: "vip", type: "physical", icon: Star, price: "R$15K–50K/jogo" },
  { id: "instagram_post", name: "Instagram — Sponsored Post", category: "social_post", type: "digital", icon: Globe, price: "R$2K–8K/post" },
  { id: "youtube_video", name: "YouTube — Sponsored Video", category: "youtube", type: "digital", icon: Globe, price: "R$5K–25K/vídeo" },
  { id: "player_content", name: "Player Brand Integration", category: "influencer", type: "digital", icon: Users, price: "R$5K–30K/campanha" },
  { id: "stadium_naming", name: "Stadium Area Naming Rights", category: "naming_rights", type: "physical", icon: MapPin, price: "Sob consulta" },
  { id: "matchday_activation", name: "Matchday Fan Zone Activation", category: "activation", type: "physical", icon: Zap, price: "R$10K–40K/jogo" },
  { id: "youth_academy", name: "Youth Academy Co-Branding", category: "academy", type: "community", icon: Heart, price: "R$10K–35K/mês" },
];

const BARTER_COMPONENTS: Component[] = [
  { id: "equipment_supply", name: "Equipment / Gear Supply", category: "equipment", type: "barter", icon: Package, price: "Troca" },
  { id: "food_beverage", name: "Food & Beverage Supply", category: "food", type: "barter", icon: Package, price: "Troca" },
  { id: "tech_services", name: "Tech / IT Services", category: "tech", type: "barter", icon: Package, price: "Troca" },
  { id: "transport_logistics", name: "Transport / Logistics", category: "logistics", type: "barter", icon: Package, price: "Troca" },
  { id: "media_production", name: "Media Production Services", category: "media", type: "barter", icon: Package, price: "Troca" },
];

const NIL_COMPONENTS: Component[] = [
  { id: "sponsored_posts", name: "Sponsored Social Posts", category: "content", type: "digital", icon: Globe, price: "R$1K–15K/post" },
  { id: "content_collab", name: "Co-created Content Series", category: "content", type: "digital", icon: FileText, price: "Sob consulta" },
  { id: "appearance_fee", name: "Matchday / Event Appearance", category: "appearance", type: "physical", icon: Users, price: "Sob consulta" },
  { id: "image_usage_rights", name: "Image/Likeness Usage Rights", category: "rights", type: "legal", icon: Star, price: "Sob consulta" },
  { id: "meet_and_greet", name: "Fan Meet & Greet", category: "activation", type: "physical", icon: Heart, price: "Sob consulta" },
  { id: "social_takeover", name: "Channel Takeover", category: "content", type: "digital", icon: Zap, price: "R$3K–20K" },
];

const SOCIAL_COMPONENTS: Component[] = [
  { id: "youth_sport", name: "Youth Sport Program", category: "sport", type: "social", icon: Heart, price: "IR Dedutível" },
  { id: "digital_inclusion", name: "Digital Inclusion", category: "education", type: "social", icon: Globe, price: "IR Dedutível" },
  { id: "environmental", name: "Environmental / ESG", category: "environment", type: "social", icon: Heart, price: "IR Dedutível" },
  { id: "community_health", name: "Community Health", category: "health", type: "social", icon: Heart, price: "IR Dedutível" },
];

// ── Package counterpart auto-selection ──────────────────────────────────────
// When a primary category item is selected, these related categories are auto-included
const PACKAGE_COUNTERPARTS: Record<string, string[]> = {
  jersey: ["training_kit", "press_backdrop"],
  led_board: ["scoreboard", "banner"],
  vip_area: ["press_backdrop"],
  social_post: ["stories", "reels"],
};


const ALL_STRATEGIES: Strategy[] = [
  { key: "awareness", label: "Brand Awareness", description: "Maximum visibility — LED, jersey, TV exposure, city-wide recognition", icon: Globe, color: "blue" },
  { key: "fan_engagement", label: "Fan Engagement", description: "Deep fan connection — activations, experiences, loyalty programs", icon: Users, color: "green" },
  { key: "premium_branding", label: "Premium Branding", description: "Luxury positioning — VIP zones, hospitality, exclusive association", icon: Star, color: "purple" },
  { key: "esg", label: "ESG / Sustainability", description: "Social impact, environmental programs, community responsibility", icon: Heart, color: "emerald" },
  { key: "digital_social", label: "Digital & Social", description: "Social media, content creation, influencer, digital-first activation", icon: Zap, color: "amber" },
  { key: "community", label: "Community", description: "Local community programs, grassroots, Curitiba market presence", icon: MapPin, color: "orange" },
  { key: "youth", label: "Youth Development", description: "Youth academy, sport school, next-generation programs", icon: Heart, color: "pink" },
  { key: "hospitality", label: "Hospitality / B2B", description: "Client entertainment, matchday VIP, B2B relationship building", icon: Star, color: "slate" },
  { key: "barter_negotiation", label: "Barter Negotiation", description: "Goods/service exchange, cost reduction, procurement partnership", icon: Repeat2, color: "yellow" },
  { key: "hybrid_activation", label: "Hybrid Activation", description: "Mix of physical, digital, and community touchpoints for full impact", icon: TrendingUp, color: "indigo" },
];

// ── Step indicator ─────────────────────────────────────────────────────────
function StepIndicator({ current }: { current: number }) {
  return (
    <div className="flex items-center justify-center gap-1 mb-8 overflow-x-auto pb-1">
      {STEPS.map((s, i) => (
        <React.Fragment key={s.n}>
          <div className="flex flex-col items-center gap-1 min-w-[56px]">
            <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
              s.n < current ? "bg-primary text-primary-foreground" :
              s.n === current ? "bg-primary text-primary-foreground ring-4 ring-primary/20" :
              "bg-muted text-muted-foreground"
            }`}>
              {s.n < current ? <Check className="h-4 w-4" /> : s.n}
            </div>
            <span className={`text-[10px] text-center leading-tight ${s.n === current ? "text-primary font-medium" : "text-muted-foreground"}`}>
              {s.label}
            </span>
          </div>
          {i < STEPS.length - 1 && (
            <div className={`h-0.5 w-6 flex-shrink-0 mb-4 transition-colors ${s.n < current ? "bg-primary" : "bg-border"}`} />
          )}
        </React.Fragment>
      ))}
    </div>
  );
}


// ── DB inventory item type ─────────────────────────────────────────────────
type DbInventoryItem = {
  id: string;
  name: string;
  description: string | null;
  inventory_type: string;
  category: string;
  unit_type: string | null;
  unit?: string | null;
  slot_timing: string | null;
  slot_duration_sec: number | null;
  total_quantity: number | null;
  quantity_sold: number | null;
  quantity_reserved?: number | null;
  price_min: number | null;
  price_max: number | null;
  price_small: number | null;
  price_medium: number | null;
  price_large: number | null;
  price_enterprise: number | null;
  availability: string;
  is_exclusive: boolean | null;
};

type SelectedInventoryLine = {
  inventory_id: string;
  name: string;
  quantity: number;
  scope: string;
  slot_timing: string | null;
  price_agreed: number | null;
};

// ── Main Wizard Component ─────────────────────────────────────────────────
export function ProposalWizard({
  companies,
  campaigns,
  preselectedCompanyId = "",
}: {
  companies: Company[];
  campaigns: Campaign[];
  preselectedCompanyId?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();

  const [step, setStep] = useState(1);
  // Stable key for SSR/hydration; reuse sessionStorage after mount for draft resume
  const [sessionKey, setSessionKey] = useState(() => crypto.randomUUID());
  const draftRestoreStarted = React.useRef(false);
  // If the user clicks through before the draft GET returns, do not overwrite their picks
  const userInteracted = React.useRef(false);
  const markInteracted = useCallback(() => { userInteracted.current = true; }, []);

  // Wizard state
  const [proposalType, setProposalType] = useState<ProposalType>("sponsorship");
  const [barterSplitTemplate, setBarterSplitTemplate] = useState<BarterSplitTemplateKey | null>(null);
  const [selectedCompany, setSelectedCompany] = useState<Company | null>(() => {
    if (preselectedCompanyId) {
      return companies.find(c => c.id === preselectedCompanyId) ?? null;
    }
    return null;
  });
  const [companySearch, setCompanySearch] = useState("");
  const [matches, setMatches] = useState<MatchOption[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>("");
  const [selectedComponents, setSelectedComponents] = useState<string[]>([]);
  const [selectedInventoryLines, setSelectedInventoryLines] = useState<SelectedInventoryLine[]>([]);
  const [dbInventory, setDbInventory] = useState<DbInventoryItem[]>([]);
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const [inventorySearch, setInventorySearch] = useState("");
  const [inventoryPage, setInventoryPage] = useState(0);
  const [selectedStrategies, setSelectedStrategies] = useState<string[]>([]);
  const [customBrief, setCustomBrief] = useState("");
  const [generating, setGenerating] = useState(false);
  const [generatedId, setGeneratedId] = useState<string | null>(null);

  // Save draft to DB
  const saveDraft = useCallback(async (updates: Record<string, unknown>) => {
    await fetch("/api/proposals/wizard", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ session_key: sessionKey, ...updates }),
    });
  }, [sessionKey]);

  function beginFreshSession() {
    const fresh = crypto.randomUUID();
    sessionStorage.removeItem("wizard_session");
    sessionStorage.setItem("wizard_session", fresh);
    setSessionKey(fresh);
  }

  // Resolve session + restore draft (including selected_inventory_lines)
  useEffect(() => {
    if (draftRestoreStarted.current) return;
    draftRestoreStarted.current = true;

    // Opening from a company page must always start fresh — never resume another draft
    if (preselectedCompanyId) {
      sessionStorage.setItem("wizard_session", sessionKey);
      return;
    }

    const existing = sessionStorage.getItem("wizard_session");
    const key = existing || sessionKey;
    if (!existing) sessionStorage.setItem("wizard_session", key);
    if (key !== sessionKey) setSessionKey(key);

    fetch(`/api/proposals/wizard?session=${encodeURIComponent(key)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d: {
        draft?: {
          current_step?: number;
          proposal_type?: ProposalType;
          company_id?: string | null;
          selected_components?: string[];
          selected_strategies?: string[];
          custom_brief?: string | null;
          status?: string | null;
          generated_proposal_id?: string | null;
          generation_options?: { selected_inventory_lines?: SelectedInventoryLine[] } | null;
        } | null;
      }) => {
        if (userInteracted.current) return;
        const draft = d.draft;
        if (!draft) return;

        // Finished drafts must not resume — mint a new session for the next proposal
        if (draft.status === "completed" || draft.generated_proposal_id) {
          beginFreshSession();
          return;
        }

        // Closed/missing company → stay on step 1; do not jump mid-wizard
        if (draft.company_id) {
          const company = companies.find((c) => c.id === draft.company_id);
          if (!company) return;
          setSelectedCompany(company);
        }

        if (typeof draft.current_step === "number" && draft.current_step >= 1 && draft.current_step <= 6) {
          setStep(draft.current_step);
        }
        if (draft.proposal_type) setProposalType(draft.proposal_type);
        if (Array.isArray(draft.selected_components)) setSelectedComponents(draft.selected_components);
        if (Array.isArray(draft.selected_strategies)) setSelectedStrategies(draft.selected_strategies);
        if (typeof draft.custom_brief === "string") setCustomBrief(draft.custom_brief);
        const lines = draft.generation_options?.selected_inventory_lines;
        if (Array.isArray(lines) && lines.length > 0) setSelectedInventoryLines(lines);
      })
      .catch(() => {/* non-blocking */});
  }, [sessionKey, companies, preselectedCompanyId]);

  // Fetch upcoming matches once, for the optional per-match scoping picker in step 2
  useEffect(() => {
    fetch("/api/matches?limit=20", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setMatches(d.data ?? []))
      .catch(() => {});
  }, []);

  // Fetch live inventory when reaching step 3 (sponsorship/mixed) — always refetch for freshness
  useEffect(() => {
    if (step === 3 && (proposalType === "sponsorship" || proposalType === "mixed")) {
      setInventoryLoading(true);
      fetch("/api/inventory?status=active", { cache: "no-store", headers: { "Cache-Control": "no-cache" } })
        .then(r => r.json())
        .then(d => setDbInventory(d.items ?? d.data ?? []))
        .catch(() => {})
        .finally(() => setInventoryLoading(false));
    }
  }, [step, proposalType]);

  function getPriceForCompany(item: DbInventoryItem): number | null {
    return resolveRate(item, selectedCompany?.company_size ?? "medium").amount;
  }

  function toggleInventoryLine(item: DbInventoryItem) {
    markInteracted();
    const exists = selectedInventoryLines.find(l => l.inventory_id === item.id);
    if (exists) {
      setSelectedInventoryLines(prev => prev.filter(l => l.inventory_id !== item.id));
    } else {
      if (effectiveAvailability(item).state === "sold_out") {
        toast({ variant: "destructive", title: `${item.name} is sold out`, description: effectiveAvailability(item).reason });
        return;
      }
      const price = getPriceForCompany(item);
      const newLine = {
        inventory_id: item.id,
        name: item.name,
        quantity: 1,
        scope: resolveUnit(item).unit,
        slot_timing: item.slot_timing ?? null,
        price_agreed: price,
      };
      // Auto-include counterpart categories
      const counterpartCategories = PACKAGE_COUNTERPARTS[item.category ?? ""] ?? [];
      const counterpartItems = counterpartCategories.length > 0
        ? dbInventory.filter(i =>
            counterpartCategories.includes(i.category ?? "") &&
            !selectedInventoryLines.find(l => l.inventory_id === i.id) &&
            i.id !== item.id &&
            effectiveAvailability(i).state !== "sold_out"
          ).slice(0, MAX_AUTO_COUNTERPARTS) // a category can hold a dozen items; suggest a few, the rest can be added by hand
        : [];
      const counterpartLines = counterpartItems.map(ci => ({
        inventory_id: ci.id,
        name: ci.name,
        quantity: 1,
        scope: resolveUnit(ci).unit,
        slot_timing: ci.slot_timing ?? null,
        price_agreed: getPriceForCompany(ci),
      }));
      if (counterpartLines.length > 0) {
        toast({ title: `Auto-selected ${counterpartLines.length} counterpart item${counterpartLines.length > 1 ? "s" : ""}`, description: counterpartItems.map(ci => ci.name).join(", ") });
      }
      setSelectedInventoryLines(prev => [...prev, newLine, ...counterpartLines]);
    }
  }

  function updateLineQty(inventoryId: string, qty: number) {
    // never more units than are left in the catalog
    const item = dbInventory.find(i => i.id === inventoryId);
    const remaining = item ? effectiveAvailability(item).remaining : Infinity;
    if (qty > remaining) toast({ variant: "destructive", title: `Only ${remaining} available`, description: item?.name });
    setSelectedInventoryLines(prev => prev.map(l => l.inventory_id === inventoryId ? { ...l, quantity: Math.min(Math.max(1, qty), Math.max(1, remaining)) } : l));
  }

  /** GC-10: null rates are unpriced — show "price on request" instead of R$ 0. */
  function packageTotalLabel(): string {
    const unpriced = selectedInventoryLines.filter((l) => l.price_agreed == null).length;
    const pricedSum = selectedInventoryLines.reduce(
      (sum, l) => sum + (l.price_agreed != null ? l.price_agreed * l.quantity : 0),
      0,
    );
    if (selectedInventoryLines.length === 0) return "";
    if (unpriced === selectedInventoryLines.length || (pricedSum <= 0 && unpriced > 0)) {
      return "price on request";
    }
    const sumLabel = `R$${pricedSum.toLocaleString("pt-BR")}`;
    return unpriced > 0 ? `${sumLabel} + items on request` : sumLabel;
  }

  function next() {
    markInteracted();
    saveDraft({
      current_step: step + 1,
      proposal_type: proposalType,
      company_id: selectedCompany?.id,
      selected_components: selectedComponents,
      selected_inventory_lines: selectedInventoryLines,
      selected_strategies: selectedStrategies,
      custom_brief: customBrief,
    }).catch(() => {/* non-blocking */});
    setStep(s => Math.min(s + 1, 6));
  }
  function back() {
    markInteracted();
    setStep(s => Math.max(s - 1, 1));
  }

  // ── Generate proposal ────────────────────────────────────────────────────
  async function generateProposal(): Promise<GenerateAttempt> {
    if (!selectedCompany) return { ok: false, error: "Select a company" };
    setGenerating(true);
    try {
      // Step 1: create campaign if none selected
      // only a club-wide campaign or one made for this company; never another sponsor's
      const campaign = campaigns.find(c => c.status === "active" && (!c.company_id || c.company_id === selectedCompany?.id)) ?? null;

      // Step 2: generate via existing proposal generation pipeline
      const res = await fetch("/api/proposals/wizard/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          session_key: sessionKey,
          proposal_type: proposalType,
          company_id: selectedCompany.id,
          campaign_id: campaign?.id ?? null,
          match_id: selectedMatchId || null,
          selected_components: selectedComponents,
          selected_inventory_lines: selectedInventoryLines,
          selected_strategies: selectedStrategies,
          custom_brief: customBrief,
          barter_split_template: proposalType === "barter" ? barterSplitTemplate : null,
        }),
      });
      const j = await res.json() as { proposal_id?: string; error?: string; code?: string };
      if (!res.ok || !j.proposal_id) {
        return { ok: false, error: j.error ?? "Generation failed", code: j.code };
      }
      // Server already marks the draft completed + generated_proposal_id; clear the
      // browser session so a later /proposals/new in this tab cannot resume it.
      beginFreshSession();
      setGeneratedId(j.proposal_id);
      setStep(6);
      toast({ variant: "success", title: "Proposal generated!", description: "Review your proposal below." });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Unknown error" };
    } finally {
      setGenerating(false);
    }
  }

  // Found in the 2026-09-23 UX audit: this dropdown rendered all 537
  // companies into the DOM at once even before typing a search term. Once
  // a real search term narrows the match set, show everything that
  // matches (typically a handful) — only cap the unfiltered browse state.
  const COMPANY_PICKER_LIMIT = 40;
  const allFilteredCompanies = companies.filter(c =>
    c.company_name.toLowerCase().includes(companySearch.toLowerCase()) ||
    (c.industry ?? "").toLowerCase().includes(companySearch.toLowerCase())
  );
  // the chosen company is always listed (first), even when it is beyond the first 40 of the unfiltered browse list
  const browsed = companySearch ? allFilteredCompanies : allFilteredCompanies.slice(0, COMPANY_PICKER_LIMIT);
  const filteredCompanies = selectedCompany && !browsed.some(c => c.id === selectedCompany.id)
    ? [selectedCompany, ...browsed]
    : browsed;
  const companiesHidden = companySearch ? 0 : Math.max(0, allFilteredCompanies.length - COMPANY_PICKER_LIMIT);

  const INVENTORY_PAGE_SIZE = 8;
  const inventorySearchLower = inventorySearch.trim().toLowerCase();
  const filteredInventory = dbInventory.filter((item) => {
    if (!inventorySearchLower) return true;
    const catLabel = (INVENTORY_CATEGORY_LABEL[item.category ?? ""] ?? humanizeCategory(item.category)).toLowerCase();
    return (
      item.name.toLowerCase().includes(inventorySearchLower) ||
      catLabel.includes(inventorySearchLower) ||
      (item.slot_timing ?? "").toLowerCase().includes(inventorySearchLower) ||
      (item.category ?? "").toLowerCase().includes(inventorySearchLower)
    );
  });
  const sortedInventory = [...filteredInventory].sort((a, b) =>
    (a.category ?? "").localeCompare(b.category ?? "") || a.name.localeCompare(b.name)
  );
  const inventoryTotalPages = Math.max(1, Math.ceil(sortedInventory.length / INVENTORY_PAGE_SIZE));
  const safeInventoryPage = Math.min(inventoryPage, inventoryTotalPages - 1);
  const pageInventory = sortedInventory.slice(
    safeInventoryPage * INVENTORY_PAGE_SIZE,
    safeInventoryPage * INVENTORY_PAGE_SIZE + INVENTORY_PAGE_SIZE,
  );
  const pageCategories = Array.from(new Set(pageInventory.map((i) => i.category)));

  const availableComponents = proposalType === "barter" ? BARTER_COMPONENTS :
    proposalType === "lei_de_incentivo" ? SOCIAL_COMPONENTS :
    proposalType === "grant_esg" ? SOCIAL_COMPONENTS :
    proposalType === "nil_creator" ? NIL_COMPONENTS :
    proposalType === "mixed" ? [...INVENTORY_COMPONENTS, ...BARTER_COMPONENTS.slice(0,3), ...SOCIAL_COMPONENTS.slice(0,2)] :
    INVENTORY_COMPONENTS;

  const recommendedStrategies = selectedCompany ? ALL_STRATEGIES.filter(s => {
    const bt = selectedCompany.business_type ?? "B2C";
    const seg = selectedCompany.segment ?? "local";
    if (proposalType === "lei_de_incentivo" || proposalType === "grant_esg") return ["esg", "community", "youth"].includes(s.key);
    if (proposalType === "barter") return ["barter_negotiation", "hybrid_activation", "community"].includes(s.key);
    if (proposalType === "nil_creator") return ["digital_social", "fan_engagement", "hybrid_activation"].includes(s.key);
    if (bt === "B2B") return ["hospitality", "premium_branding", "awareness", "barter_negotiation", "hybrid_activation"].includes(s.key);
    if (seg === "local") return ["community", "fan_engagement", "awareness", "digital_social"].includes(s.key);
    if (seg === "national" || seg === "international") return ["awareness", "premium_branding", "digital_social", "esg"].includes(s.key);
    return true;
  }) : ALL_STRATEGIES.slice(0, 5);

  const colorMap: Record<string, string> = {
    blue: "border-blue-400 bg-blue-50 dark:bg-blue-900/20",
    amber: "border-amber-400 bg-amber-50 dark:bg-amber-900/20",
    green: "border-green-400 bg-green-50 dark:bg-green-900/20",
    purple: "border-purple-400 bg-purple-50 dark:bg-purple-900/20",
    emerald: "border-emerald-400 bg-emerald-50 dark:bg-emerald-900/20",
    orange: "border-orange-400 bg-orange-50 dark:bg-orange-900/20",
    pink: "border-pink-400 bg-pink-50 dark:bg-pink-900/20",
    slate: "border-slate-400 bg-slate-50 dark:bg-slate-800/40",
    yellow: "border-yellow-400 bg-yellow-50 dark:bg-yellow-900/20",
    indigo: "border-indigo-400 bg-indigo-50 dark:bg-indigo-900/20",
    teal: "border-teal-400 bg-teal-50 dark:bg-teal-900/20",
    cyan: "border-cyan-400 bg-cyan-50 dark:bg-cyan-900/20",
  };

  return (
    <div className="max-w-3xl mx-auto pb-28">
      <StepIndicator current={step} />

      {/* ── STEP 1: Proposal Type ── */}
      {step === 1 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><FileText className="h-5 w-5 text-primary" /> What type of proposal?</CardTitle>
            <CardDescription>Choose the proposal category — this shapes the components, pricing, and AI strategy generation.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {PROPOSAL_CLUSTERS.map(cluster => (
              <div key={cluster} className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{cluster}</div>
                <div className="space-y-2">
                  {PROPOSAL_TYPES.filter(pt => pt.cluster === cluster).map(pt => (
                    <button
                      key={pt.type}
                      onClick={() => { markInteracted(); setProposalType(pt.type); }}
                      className={`w-full flex items-start gap-4 rounded-xl border-2 p-4 text-left transition-all ${
                        proposalType === pt.type
                          ? colorMap[pt.color] + " border-opacity-100"
                          : "border-border hover:border-muted-foreground/40 bg-card"
                      }`}
                    >
                      <div className={`mt-0.5 rounded-lg p-2 ${proposalType === pt.type ? "bg-white/60 dark:bg-black/20" : "bg-muted"}`}>
                        <pt.icon className="h-5 w-5" />
                      </div>
                      <div className="flex-1">
                        <div className="font-semibold flex items-center gap-2">
                          {pt.label}
                          {proposalType === pt.type && <Check className="h-4 w-4 text-green-500" />}
                        </div>
                        <div className="text-sm text-muted-foreground mt-0.5">{pt.description}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div className="flex justify-end pt-2">
              <Button onClick={next} className="gap-2">Continue <ChevronRight className="h-4 w-4" /></Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── STEP 2: Select Company ── */}
      {step === 2 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Building2 className="h-5 w-5 text-primary" /> Select sponsor company</CardTitle>
            <CardDescription>Pick the company this proposal is for. Their intelligence profile will guide AI generation.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <input
              type="text"
              placeholder="Search companies..."
              value={companySearch}
              onChange={e => setCompanySearch(e.target.value)}
              className="w-full rounded-lg border bg-background px-3 py-2 text-sm text-foreground placeholder:text-slate-400 outline-none focus:ring-1 focus:ring-ring"
            />
            {companiesHidden > 0 && (
              <p className="text-xs text-muted-foreground">Showing {filteredCompanies.length} of {allFilteredCompanies.length} companies. Type a name above to find the rest.</p>
            )}
            <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
              {filteredCompanies.map(c => (
                <button
                  key={c.id}
                  onClick={() => { markInteracted(); setSelectedCompany(c); }}
                  className={`w-full flex items-center gap-3 rounded-xl border-2 p-3 text-left transition-all ${
                    selectedCompany?.id === c.id
                      ? "border-primary bg-primary/5"
                      : "border-border hover:border-muted-foreground/40 bg-card"
                  }`}
                >
                  {c.logo_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.logo_url} alt={c.company_name} className="w-10 h-10 rounded-lg object-contain bg-white border" />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                      <Building2 className="h-5 w-5 text-primary" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate">{c.company_name}</div>
                    <div className="text-xs text-muted-foreground flex gap-2 flex-wrap mt-0.5">
                      {c.industry && <span>{c.industry}</span>}
                      {c.segment && <span className="capitalize">· {c.segment}</span>}
                      {c.business_type && <span>· {c.business_type}</span>}
                    </div>
                  </div>
                  {selectedCompany?.id === c.id && <Check className="h-4 w-4 text-primary flex-shrink-0" />}
                </button>
              ))}
              {filteredCompanies.length === 0 && (
                <div className="text-center py-6 text-muted-foreground text-sm">No companies found. <a href="/companies/new" className="text-primary underline">Add a company first.</a></div>
              )}
              {!companySearch && allFilteredCompanies.length > COMPANY_PICKER_LIMIT && (
                <p className="text-center text-xs text-muted-foreground py-1">
                  Showing {filteredCompanies.length} of {allFilteredCompanies.length} — type to search the rest
                </p>
              )}
            </div>

            {/* Company intelligence summary */}
            {selectedCompany && (
              <div className="rounded-xl bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 p-4">
                <div className="text-xs font-semibold text-blue-700 dark:text-blue-300 mb-2 flex items-center gap-1"><Brain className="h-3.5 w-3.5" /> Intelligence preview</div>
                <div className="grid grid-cols-2 gap-2 text-xs text-blue-700 dark:text-blue-300">
                  <div><span className="opacity-60">Industry:</span> {selectedCompany.industry ?? "Unknown"}</div>
                  <div><span className="opacity-60">Type:</span> {selectedCompany.business_type ?? "Unknown"}</div>
                  <div><span className="opacity-60">Scope:</span> <span className="capitalize">{selectedCompany.segment ?? "Unknown"}</span></div>
                  <div><span className="opacity-60">Size:</span> <span className="capitalize">{selectedCompany.company_size ?? "Unknown"}</span></div>
                  {selectedCompany.notes && <div className="col-span-2 opacity-70 italic">{selectedCompany.notes.slice(0, 120)}</div>}
                </div>
              </div>
            )}

            {/* Optional per-match scoping */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">Scope to a match (optional)</label>
              <select
                value={selectedMatchId}
                onChange={(e) => setSelectedMatchId(e.target.value)}
                className="w-full rounded-lg border bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-1 focus:ring-ring"
              >
                <option value="">Not tied to a specific match</option>
                {matches.map((m) => (
                  <option key={m.id} value={m.id}>
                    vs {m.opponent} · {new Date(m.match_date + "T00:00:00").toLocaleDateString("pt-BR")}
                  </option>
                ))}
              </select>
              {matches.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  No matches loaded yet — add one under <a href="/matches" className="text-primary underline">Matches</a> to enable per-match proposals.
                </p>
              )}
            </div>

            <div className="flex justify-between pt-2">
              <Button variant="outline" onClick={back} className="gap-2"><ChevronLeft className="h-4 w-4" /> Back</Button>
              <Button onClick={next} disabled={!selectedCompany} className="gap-2">Continue <ChevronRight className="h-4 w-4" /></Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── STEP 3: Inventory / Components ── */}
      {step === 3 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Package className="h-5 w-5 text-primary" /> Select inventory items</CardTitle>
            <CardDescription>
              Pick individual sponsorship units. Prices shown are for{" "}
              <span className="font-medium capitalize">{selectedCompany?.company_size ?? "medium"}</span>-sized companies.
              {selectedInventoryLines.length > 0 && (
                <span className="ml-2 text-emerald-600 font-medium">
                  Package total: {packageTotalLabel()}
                </span>
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {inventoryLoading && (
              <div className="flex items-center justify-center py-8 text-muted-foreground text-sm gap-2">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading inventory…
              </div>
            )}

            {/* Live DB inventory for sponsorship/mixed — search + pager (~8/page) */}
            {!inventoryLoading && (proposalType === "sponsorship" || proposalType === "mixed") && dbInventory.length > 0 && (
              <>
                <div className="sticky top-0 z-10 -mx-1 px-1 py-2 bg-card/95 backdrop-blur-sm border-b space-y-2">
                  <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                    <input
                      type="search"
                      value={inventorySearch}
                      onChange={(e) => {
                        setInventorySearch(e.target.value);
                        setInventoryPage(0);
                      }}
                      placeholder="Search inventory by name, category, timing…"
                      className="flex-1 rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-ring"
                    />
                    <div className="text-xs text-muted-foreground whitespace-nowrap">
                      <span className="font-medium text-foreground">{selectedInventoryLines.length}</span> selected
                      {selectedInventoryLines.length > 0 && (
                        <span className="ml-2 text-emerald-600 font-medium">
                          {packageTotalLabel()}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                      {sortedInventory.length === 0
                        ? "No matches"
                        : `Showing ${safeInventoryPage * INVENTORY_PAGE_SIZE + 1}–${Math.min((safeInventoryPage + 1) * INVENTORY_PAGE_SIZE, sortedInventory.length)} of ${sortedInventory.length}`}
                    </p>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 px-2"
                        disabled={safeInventoryPage <= 0}
                        onClick={() => setInventoryPage(Math.max(0, safeInventoryPage - 1))}
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </Button>
                      <span className="text-xs font-medium tabular-nums px-1">
                        Page {safeInventoryPage + 1}/{inventoryTotalPages}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 px-2"
                        disabled={safeInventoryPage >= inventoryTotalPages - 1}
                        onClick={() => setInventoryPage(Math.min(inventoryTotalPages - 1, safeInventoryPage + 1))}
                      >
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </div>

                {selectedInventoryLines.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedInventoryLines.map((line) => (
                      <button
                        key={line.inventory_id}
                        type="button"
                        title="Remove from package"
                        onClick={() => {
                          markInteracted();
                          setSelectedInventoryLines((prev) => prev.filter((l) => l.inventory_id !== line.inventory_id));
                        }}
                        className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/5 px-2.5 py-1 text-xs font-medium text-foreground hover:bg-primary/10"
                      >
                        {line.name}
                        {line.quantity > 1 ? ` ×${line.quantity}` : ""}
                        <X className="h-3 w-3 text-muted-foreground" />
                      </button>
                    ))}
                  </div>
                )}

                {pageCategories.map((cat) => {
                  const categoryFiltered = filteredInventory.filter((i) => i.category === cat);
                  const items = pageInventory.filter((i) => i.category === cat);
                  const pageStartsMidCategory =
                    safeInventoryPage > 0 &&
                    sortedInventory[(safeInventoryPage * INVENTORY_PAGE_SIZE) - 1]?.category === cat;
                  return (
                    <div key={cat ?? "other"}>
                      <div className="flex items-center justify-between mb-2">
                        <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                          {INVENTORY_CATEGORY_LABEL[cat ?? ""] ?? humanizeCategory(cat)}
                          {pageStartsMidCategory ? " (cont.)" : ""}
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => categoryFiltered.forEach((item) => {
                              if (effectiveAvailability(item).state !== "sold_out" && !selectedInventoryLines.find((l) => l.inventory_id === item.id)) {
                                toggleInventoryLine(item);
                              }
                            })}
                            className="text-xs text-primary hover:underline"
                          >Select all</button>
                          <span className="text-slate-300">|</span>
                          <button
                            type="button"
                            onClick={() => {
                              markInteracted();
                              setSelectedInventoryLines((prev) => prev.filter((l) => !categoryFiltered.find((i) => i.id === l.inventory_id)));
                            }}
                            className="text-xs text-slate-400 hover:text-slate-600 hover:underline"
                          >Deselect all</button>
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        {items.map((item) => {
                          const line = selectedInventoryLines.find((l) => l.inventory_id === item.id);
                          const isSelected = !!line;
                          const rate = resolveRate(item, selectedCompany?.company_size ?? "medium");
                          const price = rate.amount;
                          const eff = effectiveAvailability(item);
                          const soldOut = eff.state === "sold_out";
                          return (
                            <div key={item.id} className={`rounded-xl border-2 p-3 transition-all ${soldOut ? "opacity-60 border-border bg-muted/40" : isSelected ? "border-primary bg-primary/5" : "border-border hover:border-muted-foreground/40 bg-card"}`}>
                              <div className="flex items-start gap-3">
                                <button
                                  type="button"
                                  onClick={() => toggleInventoryLine(item)}
                                  disabled={soldOut && !isSelected}
                                  className={`mt-0.5 h-5 w-5 rounded border-2 flex items-center justify-center shrink-0 transition-colors disabled:cursor-not-allowed ${isSelected ? "bg-primary border-primary text-white" : "border-slate-300"}`}
                                >
                                  {isSelected && <Check className="h-3 w-3" />}
                                </button>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-sm font-medium">{item.name}</span>
                                    {item.is_exclusive && <span className="text-[10px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full font-medium">Exclusive</span>}
                                    {soldOut && <span className="text-[10px] bg-red-100 text-red-600 px-1.5 py-0.5 rounded-full font-medium" title={eff.reason}>Sold out</span>}
                                    {eff.state === "limited" && <span className="text-[10px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full font-medium">Limited</span>}
                                  </div>
                                  <div className="flex items-center gap-3 mt-1 flex-wrap text-xs text-muted-foreground">
                                    {price != null ? (
                                      <span className="text-emerald-700 font-medium">R${price.toLocaleString("pt-BR")} {rate.unit.label}{rate.unit.assumed ? " (assumed)" : ""}</span>
                                    ) : (
                                      <span className="text-amber-700 font-medium">price on request</span>
                                    )}
                                    {rate.outsideCatalogRange && (
                                      <span
                                        className="bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded"
                                        title={`Catalog range: R$${(rate.range.min ?? 0).toLocaleString("pt-BR")} – R$${(rate.range.max ?? 0).toLocaleString("pt-BR")}`}
                                      >
                                        Price differs from catalog range — confirm
                                      </span>
                                    )}
                                    {item.slot_timing && <span className="bg-slate-100 px-1.5 py-0.5 rounded capitalize">{item.slot_timing.replace(/_/g, " ")}</span>}
                                    {item.slot_duration_sec && <span>{item.slot_duration_sec}s slot</span>}
                                    <span>{eff.remaining} of {eff.total} available</span>
                                  </div>
                                </div>
                                {isSelected && (
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button type="button" onClick={() => updateLineQty(item.id, (line?.quantity ?? 1) - 1)} className="h-6 w-6 rounded border flex items-center justify-center text-sm hover:bg-slate-100">−</button>
                                    <span className="text-sm font-medium w-5 text-center">{line?.quantity ?? 1}</span>
                                    <button type="button" onClick={() => updateLineQty(item.id, (line?.quantity ?? 1) + 1)} className="h-6 w-6 rounded border flex items-center justify-center text-sm hover:bg-slate-100">+</button>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                {sortedInventory.length === 0 && (
                  <p className="text-sm text-muted-foreground text-center py-6">No inventory matches “{inventorySearch.trim()}”.</p>
                )}
              </>
            )}

            {/* Fallback static list for barter/lei + when DB empty */}
            {!inventoryLoading && (proposalType === "barter" || proposalType === "lei_de_incentivo" || proposalType === "grant_esg" || proposalType === "nil_creator" || dbInventory.length === 0) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {availableComponents.map(comp => {
                  const selected = selectedComponents.includes(comp.id);
                  return (
                    <button
                      key={comp.id}
                      onClick={() => {
                        markInteracted();
                        setSelectedComponents(prev =>
                          prev.includes(comp.id) ? prev.filter(id => id !== comp.id) : [...prev, comp.id]
                        );
                      }}
                      className={`flex items-start gap-3 rounded-xl border-2 p-3 text-left transition-all ${selected ? "border-primary bg-primary/5" : "border-border hover:border-muted-foreground/40 bg-card"}`}
                    >
                      <div className={`mt-0.5 rounded-md p-1.5 flex-shrink-0 ${selected ? "bg-primary/10" : "bg-muted"}`}>
                        <comp.icon className="h-4 w-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium leading-tight">{comp.name}</div>
                        {comp.price && <div className="text-xs text-muted-foreground mt-0.5">{comp.price}</div>}
                      </div>
                      {selected && <Check className="h-4 w-4 text-primary flex-shrink-0 mt-0.5" />}
                    </button>
                  );
                })}
              </div>
            )}

            {proposalType === "barter" && (
              <div className="pt-2 border-t">
                <div className="text-xs font-medium text-muted-foreground mb-2">Contract split template</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(
                    [
                      { key: null, label: "AI recomendado", description: "A IA propõe o melhor split para este patrocinador" },
                      { key: "full_barter", label: "100% Permuta", description: "Sem componente em caixa" },
                      { key: "25_75", label: "25% Caixa / 75% Permuta", description: "Predominantemente permuta" },
                      { key: "50_50", label: "50% Caixa / 50% Permuta", description: "Split equilibrado" },
                      { key: "75_25", label: "75% Caixa / 25% Permuta", description: "Predominantemente caixa" },
                    ] as Array<{ key: BarterSplitTemplateKey | null; label: string; description: string }>
                  ).map(opt => (
                    <button
                      key={opt.key ?? "ai"}
                      onClick={() => setBarterSplitTemplate(opt.key)}
                      className={`flex flex-col items-start gap-0.5 rounded-xl border-2 p-3 text-left transition-all ${
                        barterSplitTemplate === opt.key ? "border-primary bg-primary/5" : "border-border hover:border-muted-foreground/40 bg-card"
                      }`}
                    >
                      <span className="text-sm font-medium">{opt.label}</span>
                      <span className="text-xs text-muted-foreground">{opt.description}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="text-xs text-muted-foreground text-center">
              {(proposalType === "sponsorship" || proposalType === "mixed") && dbInventory.length > 0
                ? `${selectedInventoryLines.length} item${selectedInventoryLines.length !== 1 ? "s" : ""} selected`
                : `${selectedComponents.length} component${selectedComponents.length !== 1 ? "s" : ""} selected`}
            </div>
            <div className="flex justify-between pt-2">
              <Button variant="outline" onClick={back} className="gap-2"><ChevronLeft className="h-4 w-4" /> Back</Button>
              <Button onClick={next} className="gap-2">Continue <ChevronRight className="h-4 w-4" /></Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── STEP 4: Strategy ── */}
      {step === 4 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Brain className="h-5 w-5 text-primary" /> Strategy selection</CardTitle>
            <CardDescription>
              {selectedCompany ? (
                <><span className="text-foreground font-medium">{selectedCompany.company_name}</span> — recommended strategies based on their profile are highlighted.</>
              ) : "Select the strategic angles for this proposal."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {recommendedStrategies.length > 0 && (
              <div className="text-xs text-muted-foreground mb-1 flex items-center gap-1">
                <Sparkles className="h-3 w-3 text-amber-500" /> AI-recommended for this company
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {ALL_STRATEGIES.map(s => {
                const selected = selectedStrategies.includes(s.key);
                const isRecommended = recommendedStrategies.some(r => r.key === s.key);
                return (
                  <button
                    key={s.key}
                    onClick={() => {
                      markInteracted();
                      setSelectedStrategies(prev =>
                        prev.includes(s.key) ? prev.filter(k => k !== s.key) : [...prev, s.key]
                      );
                    }}
                    className={`flex items-start gap-3 rounded-xl border-2 p-3 text-left transition-all relative ${
                      selected ? colorMap[s.color] + " border-opacity-100" :
                      isRecommended ? "border-amber-200 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-900/10 hover:border-amber-400" :
                      "border-border hover:border-muted-foreground/40 bg-card"
                    }`}
                  >
                    {isRecommended && !selected && (
                      <span className="absolute top-1.5 right-1.5 text-[9px] bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300 px-1.5 py-0.5 rounded-full font-medium">
                        Recommended
                      </span>
                    )}
                    <div className={`mt-0.5 rounded-md p-1.5 flex-shrink-0 ${selected ? "bg-white/60 dark:bg-black/20" : "bg-muted"}`}>
                      <s.icon className="h-4 w-4" />
                    </div>
                    <div className="flex-1 min-w-0 pr-2">
                      <div className="text-sm font-medium leading-tight">{s.label}</div>
                      <div className="text-xs text-muted-foreground mt-0.5 leading-tight">{s.description}</div>
                    </div>
                    {selected && <Check className="h-4 w-4 text-green-500 flex-shrink-0 mt-0.5" />}
                  </button>
                );
              })}
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground block mb-1">Additional brief / context (optional)</label>
              <textarea
                rows={3}
                value={customBrief}
                onChange={(e) => {
                  markInteracted();
                  setCustomBrief(e.target.value);
                }}
                placeholder="Any specific goals, tone, budget range, or context for this proposal..."
                className="w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-ring resize-none"
              />
            </div>
            <div className="flex justify-between pt-2">
              <Button variant="outline" onClick={back} className="gap-2"><ChevronLeft className="h-4 w-4" /> Back</Button>
              <Button onClick={next} className="gap-2">Continue <ChevronRight className="h-4 w-4" /></Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── STEP 5: Generate ── */}
      {step === 5 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-amber-500" /> Ready to generate</CardTitle>
            <CardDescription>Review your selections and generate the full proposal with AI.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border p-4 space-y-3 text-sm">
              <div className="flex justify-between items-center"><span className="text-muted-foreground">Proposal type</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-medium capitalize">{proposalType.replace(/_/g, " ")}</span>
                  <button onClick={() => setStep(1)} className="text-slate-400 hover:text-primary" title="Edit"><Pencil className="h-3.5 w-3.5" /></button>
                </div>
              </div>
              <div className="flex justify-between items-center"><span className="text-muted-foreground">Company</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-medium">{selectedCompany?.company_name ?? "—"}</span>
                  <button onClick={() => setStep(2)} className="text-slate-400 hover:text-primary" title="Edit"><Pencil className="h-3.5 w-3.5" /></button>
                </div>
              </div>
              <div className="flex justify-between items-start"><span className="text-muted-foreground">Components</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-medium text-right max-w-[55%]">
                    {selectedInventoryLines.length > 0
                      ? `${selectedInventoryLines.length} selected — ${selectedInventoryLines.map(l => l.name).slice(0, 3).join(", ")}${selectedInventoryLines.length > 3 ? "…" : ""}`
                      : selectedComponents.length > 0
                        ? `${selectedComponents.length} selected`
                        : "None (AI will choose)"}
                  </span>
                  <button onClick={() => setStep(3)} className="text-slate-400 hover:text-primary" title="Edit"><Pencil className="h-3.5 w-3.5" /></button>
                </div>
              </div>
              <div className="flex justify-between items-start"><span className="text-muted-foreground">Strategies</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-medium text-right max-w-[55%]">
                    {selectedStrategies.length > 0
                      ? ALL_STRATEGIES.filter(s => selectedStrategies.includes(s.key)).map(s => s.label).join(", ")
                      : "AI will recommend"
                    }
                  </span>
                  <button onClick={() => setStep(4)} className="text-slate-400 hover:text-primary" title="Edit"><Pencil className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            </div>
            <div className="rounded-xl bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 p-3 text-xs text-green-700 dark:text-green-300">
              <strong>Coritiba FC grounding active.</strong> AI will generate a full proposal referencing Couto Pereira, Verde e Branco identity, and the Curitiba/Paraná market. No competitor clubs will be mentioned.
            </div>
            <QuickBriefPanel
              companyId={selectedCompany?.id ?? ""}
              contactName={selectedCompany?.contact_name}
              contactEmail={selectedCompany?.contact_email}
              generateLabel="Generate Proposal"
              generateIcon={<Sparkles className="h-4 w-4" />}
              primaryClassName="bg-amber-500 hover:bg-amber-600 text-white"
              leftAction={
                <Button variant="outline" onClick={back} disabled={generating} className="gap-2">
                  <ChevronLeft className="h-4 w-4" /> Back
                </Button>
              }
              onGenerate={generateProposal}
            />
          </CardContent>
        </Card>
      )}

      {/* ── STEP 6: Review ── */}
      {step === 6 && generatedId && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-green-600"><Check className="h-5 w-5" /> Proposal generated!</CardTitle>
            <CardDescription>Your proposal has been created. Review, edit sections, or view the shareable landing page.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-xl bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 p-4 text-center">
              <div className="text-3xl mb-2">🎉</div>
              <div className="font-semibold text-green-700 dark:text-green-300">Proposal ready for {selectedCompany?.company_name}</div>
              <div className="text-sm text-green-600 dark:text-green-400 mt-1">Full content generated with Coritiba FC context</div>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <Button className="flex-1 gap-2" onClick={() => router.push(`/proposals/${generatedId}`)}>
                <FileText className="h-4 w-4" /> View Proposal
              </Button>
              <Button variant="outline" className="flex-1 gap-2" onClick={() => router.push(`/proposals/${generatedId}/edit`)}>
                Edit Sections
              </Button>
              <Button variant="outline" className="flex-1 gap-2" onClick={() => {
                setStep(1);
                setSelectedCompany(null);
                setSelectedComponents([]);
                setSelectedInventoryLines([]);
                setSelectedStrategies([]);
                setGeneratedId(null);
                beginFreshSession();
              }}>
                New Proposal
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
