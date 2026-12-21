/** Proposal landing-page A/B helpers (pure — safe for unit tests). */

export type AbVariant = "A" | "B";
export type AbTestElement = "hero_text" | "cta_text" | "package_layout";
export type AbTestStatus = "running" | "winner_selected" | "archived";

export type ProposalAbTestConfig = {
  element: AbTestElement;
  variant_a: string;
  variant_b: string;
  created_at: string;
  status?: AbTestStatus;
  winner?: AbVariant | null;
  winner_picked_at?: string | null;
  archived_at?: string | null;
};

export type ResolveAbInput = {
  config: ProposalAbTestConfig | null | undefined;
  previewV?: string | null;
  cookieVariant?: string | null;
};

export type ResolveAbResult = {
  /** Text/CTA variant to apply; null = show original proposal text */
  applyVariant: AbVariant | null;
  /** Record metrics with this variant; null = do not track/stamp */
  trackVariant: AbVariant | null;
  preview: boolean;
  archived: boolean;
  mode: "preview" | "archived" | "winner" | "running" | "none";
};

export function isAbVariant(raw: unknown): raw is AbVariant {
  return raw === "A" || raw === "B";
}

export function parseAbVariant(raw: unknown): AbVariant | null {
  return isAbVariant(raw) ? raw : null;
}

export function abCookieName(proposalId: string): string {
  return `msa_pab_${proposalId}`;
}

export function parseProposalAbConfig(raw: unknown): ProposalAbTestConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const element = o.element;
  if (element !== "hero_text" && element !== "cta_text" && element !== "package_layout") {
    return null;
  }
  const variant_a = typeof o.variant_a === "string" ? o.variant_a : "";
  const variant_b = typeof o.variant_b === "string" ? o.variant_b : "";
  const created_at = typeof o.created_at === "string" ? o.created_at : "";
  if (!variant_a.trim() || !variant_b.trim() || !created_at) return null;
  const statusRaw = o.status;
  const status: AbTestStatus =
    statusRaw === "winner_selected" || statusRaw === "archived" || statusRaw === "running"
      ? statusRaw
      : o.winner === "A" || o.winner === "B"
        ? "winner_selected"
        : "running";
  const winner =
    o.winner === "A" || o.winner === "B" ? o.winner : null;
  return {
    element,
    variant_a,
    variant_b,
    created_at,
    status,
    winner,
    winner_picked_at: typeof o.winner_picked_at === "string" ? o.winner_picked_at : null,
    archived_at: typeof o.archived_at === "string" ? o.archived_at : null,
  };
}

/**
 * Resolve order: preview → archived → winner → running (cookie) → none.
 */
export function resolveProposalAb(input: ResolveAbInput): ResolveAbResult {
  // Accept only exact A/B from searchParams (page passes normalized)
  const previewV = input.previewV === "A" || input.previewV === "B" ? input.previewV : null;

  if (previewV) {
    return {
      applyVariant: previewV,
      trackVariant: null,
      preview: true,
      archived: false,
      mode: "preview",
    };
  }

  const config = input.config;
  if (!config) {
    return { applyVariant: null, trackVariant: null, preview: false, archived: false, mode: "none" };
  }

  if (config.status === "archived") {
    return { applyVariant: null, trackVariant: null, preview: false, archived: true, mode: "archived" };
  }

  if (config.winner === "A" || config.winner === "B" || config.status === "winner_selected") {
    const w = config.winner === "A" || config.winner === "B" ? config.winner : null;
    if (w) {
      return {
        applyVariant: w,
        trackVariant: w,
        preview: false,
        archived: false,
        mode: "winner",
      };
    }
  }

  if (config.status === "running" || !config.status) {
    const cookie = parseAbVariant(input.cookieVariant);
    const assigned = cookie ?? null;
    if (!assigned) {
      // Middleware should have set cookie; if missing, default A for SSR safety
      return {
        applyVariant: "A",
        trackVariant: "A",
        preview: false,
        archived: false,
        mode: "running",
      };
    }
    return {
      applyVariant: assigned,
      trackVariant: assigned,
      preview: false,
      archived: false,
      mode: "running",
    };
  }

  return { applyVariant: null, trackVariant: null, preview: false, archived: false, mode: "none" };
}

export function pickNewCookieVariant(): AbVariant {
  return Math.random() < 0.5 ? "A" : "B";
}

export function variantText(config: ProposalAbTestConfig, variant: AbVariant): string {
  return variant === "A" ? config.variant_a : config.variant_b;
}

export function applyAbDisplay(opts: {
  config: ProposalAbTestConfig | null;
  applyVariant: AbVariant | null;
  originalTitle: string;
  defaultCta: string | null;
}): { heroTitle: string; ctaText: string | null; applied: boolean } {
  const { config, applyVariant, originalTitle, defaultCta } = opts;
  if (!config || !applyVariant) {
    return { heroTitle: originalTitle, ctaText: defaultCta, applied: false };
  }
  if (config.element === "hero_text") {
    return {
      heroTitle: variantText(config, applyVariant).trim() || originalTitle,
      ctaText: defaultCta,
      applied: true,
    };
  }
  if (config.element === "cta_text") {
    return {
      heroTitle: originalTitle,
      ctaText: variantText(config, applyVariant).trim() || defaultCta,
      applied: true,
    };
  }
  // package_layout: no public apply
  return { heroTitle: originalTitle, ctaText: defaultCta, applied: false };
}

export type StaffAbPreview = {
  variant: AbVariant;
  element: AbTestElement;
  heroTitle: string;
  ctaText: string;
};

/**
 * Resolves `?v=A` / `?v=B` on the internal staff view (`/proposals/[id]/view`),
 * working before or after approval without tracking views or interests.
 * Returns `preview: null` when `?v=` is absent/invalid or no A/B config exists,
 * so normal CMS viewing/editing shows the base proposal untouched.
 */
export function resolveStaffAbPreview(opts: {
  rawConfig: unknown;
  queryV?: string | null;
  originalTitle: string;
  defaultCta: string;
}): {
  config: ProposalAbTestConfig | null;
  preview: StaffAbPreview | null;
  ctaText: string;
} {
  const config = parseProposalAbConfig(opts.rawConfig);
  const previewV = opts.queryV === "A" || opts.queryV === "B" ? opts.queryV : null;
  if (!config || !previewV) {
    return { config, preview: null, ctaText: opts.defaultCta };
  }
  const ab = resolveProposalAb({ config, previewV });
  if (!ab.preview || !ab.applyVariant) {
    return { config, preview: null, ctaText: opts.defaultCta };
  }
  const display = applyAbDisplay({
    config,
    applyVariant: ab.applyVariant,
    originalTitle: opts.originalTitle,
    defaultCta: opts.defaultCta,
  });
  return {
    config,
    preview: {
      variant: ab.applyVariant,
      element: config.element,
      heroTitle: display.heroTitle,
      ctaText: display.ctaText ?? opts.defaultCta,
    },
    ctaText: display.ctaText ?? opts.defaultCta,
  };
}

export const MIN_UNIQUE_VISITORS_FOR_LEADING = 20;

/**
 * Panel comparison window: [created_at, winner_picked_at|archived_at].
 * After pick/archive, later traffic must not skew A/B metrics.
 */
export function metricsWindowFromConfig(
  config: ProposalAbTestConfig | null | undefined,
): { since: string | null; until: string | null } {
  if (!config?.created_at) return { since: null, until: null };
  const until =
    (config.winner_picked_at && config.winner_picked_at.trim()) ||
    (config.archived_at && config.archived_at.trim()) ||
    null;
  return { since: config.created_at, until };
}

export type AbVariantCounts = { A: number; B: number };

export type ProposalAbLeaderResult =
  | { leading: AbVariant; reason: "ok" }
  | { leading: null; reason: "not_enough_data" | "tie" };

export function suggestProposalAbLeader(opts: {
  uniqueVisitors: AbVariantCounts;
  interests: AbVariantCounts;
}): ProposalAbLeaderResult {
  const { uniqueVisitors, interests } = opts;
  if (
    uniqueVisitors.A < MIN_UNIQUE_VISITORS_FOR_LEADING ||
    uniqueVisitors.B < MIN_UNIQUE_VISITORS_FOR_LEADING
  ) {
    return { leading: null, reason: "not_enough_data" };
  }
  if (interests.A === interests.B) return { leading: null, reason: "tie" };
  return { leading: interests.A > interests.B ? "A" : "B", reason: "ok" };
}

export function normalizeAbConfigForSave(
  input: {
    element: AbTestElement;
    variant_a: string;
    variant_b: string;
  },
  prior: ProposalAbTestConfig | null,
): ProposalAbTestConfig {
  const now = new Date().toISOString();
  const textsChanged =
    !prior ||
    prior.element !== input.element ||
    prior.variant_a !== input.variant_a.trim() ||
    prior.variant_b !== input.variant_b.trim();
  // Create, or edit texts/element → new created_at (restart metrics window)
  return {
    element: input.element,
    variant_a: input.variant_a.trim(),
    variant_b: input.variant_b.trim(),
    created_at: textsChanged ? now : prior!.created_at,
    status: "running",
    winner: null,
    winner_picked_at: null,
    archived_at: null,
  };
}
