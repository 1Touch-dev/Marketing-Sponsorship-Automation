"use client";

type VariantM = {
  variant: "A" | "B";
  sent: number;
  opened: number;
  clicked: number;
  replied: number;
  bounced: number;
  failed: number;
  skipped: number;
  unsubscribed: number;
  complained: number;
  reply_display: string;
  click_display: string;
  open_display: string;
};

export function EmailAbResults({
  metrics,
  suggestion,
}: {
  metrics: { A: VariantM; B: VariantM; reply_sync_ran: boolean };
  suggestion: { canSuggest: boolean; suggested: "A" | "B" | null; reason: string };
}) {
  return (
    <div className="space-y-4" data-testid="email-ab-results">
      <div className="grid gap-4 sm:grid-cols-2">
        {(["A", "B"] as const).map((v) => {
          const m = metrics[v];
          return (
            <div key={v} className="rounded-lg border bg-card p-4" data-testid={`email-ab-variant-${v}`}>
              <h3 className="mb-3 text-sm font-semibold">Variant {v}</h3>
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Sent</dt>
                  <dd className="font-medium">{m.sent}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Reply rate (primary)</dt>
                  <dd className="font-medium" data-testid={`email-ab-reply-${v}`}>{m.reply_display}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Click rate</dt>
                  <dd className="font-medium" data-testid={`email-ab-click-${v}`}>{m.click_display}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Open rate</dt>
                  <dd className="text-muted-foreground" data-testid={`email-ab-open-${v}`}>{m.open_display}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Unsubscribes</dt>
                  <dd data-testid={`email-ab-unsub-${v}`}>{m.unsubscribed}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Complaints</dt>
                  <dd data-testid={`email-ab-complaint-${v}`}>{m.complained}</dd>
                </div>
                <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                  <dt>Skipped / failed / bounced</dt>
                  <dd>
                    {m.skipped} / {m.failed} / {m.bounced}
                  </dd>
                </div>
              </dl>
            </div>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground" data-testid="email-ab-suggest-hint">
        {suggestion.reason}
        {suggestion.canSuggest && suggestion.suggested
          ? ` Suggested: ${suggestion.suggested} (you still pick).`
          : ""}
      </p>
    </div>
  );
}
