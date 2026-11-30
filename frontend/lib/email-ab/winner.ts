import type { AbVariant } from "./assign";
import type { AbMetricsSummary } from "./metrics";

export const MIN_SENT_FOR_SUGGEST = 20;

export type WinnerSuggestion = {
  canSuggest: boolean;
  suggested: AbVariant | null;
  reason: string;
};

/** Suggest by reply rate only when both variants have ≥20 sent. Human still picks. */
export function suggestWinner(metrics: AbMetricsSummary): WinnerSuggestion {
  const { A, B } = metrics;
  if (A.sent < MIN_SENT_FOR_SUGGEST || B.sent < MIN_SENT_FOR_SUGGEST) {
    return {
      canSuggest: false,
      suggested: null,
      reason: `Need at least ${MIN_SENT_FOR_SUGGEST} sent per variant (A: ${A.sent}, B: ${B.sent}).`,
    };
  }
  if (!metrics.reply_sync_ran) {
    return {
      canSuggest: false,
      suggested: null,
      reason: "Reply sync has not run yet — reply rates are not reliable.",
    };
  }
  const a = A.reply_rate ?? 0;
  const b = B.reply_rate ?? 0;
  if (a === b) {
    return {
      canSuggest: true,
      suggested: null,
      reason: "Reply rates are tied — pick manually.",
    };
  }
  const suggested: AbVariant = a > b ? "A" : "B";
  return {
    canSuggest: true,
    suggested,
    reason: `Variant ${suggested} has the higher reply rate.`,
  };
}
