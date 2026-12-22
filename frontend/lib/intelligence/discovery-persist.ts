type DiscoveryLike = { competitors?: unknown[] | null; apify_used?: boolean; apify_error?: unknown };

/**
 * A discovery run is saved (7-day cache + full_intelligence) only when live web search worked and the AI found
 * competitors. An empty or AI-only run is shown to the user but must not block Apify for a week or overwrite
 * competitors from an earlier good run.
 */
export function shouldPersistDiscovery(result: DiscoveryLike | null | undefined): boolean {
  return !!result && (result.competitors?.length ?? 0) > 0 && result.apify_used === true && !result.apify_error;
}

/** Caches written before this rule existed may be empty or AI-only; those are ignored so the run retries. */
export const isUsableCachedDiscovery = shouldPersistDiscovery;
