import Image from "next/image";

export type ProposalNotReadyReason = "not_approved" | "not_frozen" | "expired";

const COPY: Record<
  ProposalNotReadyReason,
  { titlePt: string; titleEn: string; body: string }
> = {
  not_approved: {
    titlePt: "Proposta ainda não disponível",
    titleEn: "Proposal not ready",
    body: "This link is not ready for sponsors until the club approves the proposal. No offer content is shown.",
  },
  not_frozen: {
    titlePt: "Proposta ainda não disponível",
    titleEn: "Proposal not ready to share",
    body: "The approved wording has not been frozen yet, so this landing page is not ready to share. No offer content is shown.",
  },
  expired: {
    titlePt: "Esta proposta expirou",
    titleEn: "This proposal has expired",
    body: "The date this offer was reserved until has passed, so its content is no longer shown. Please contact the club to ask for an updated proposal.",
  },
};

/** Short notice for portal cards / frozen.ts consumers (same meaning as not_frozen). */
export const NOT_FROZEN_SPONSOR_NOTICE = COPY.not_frozen.body;

export function ProposalNotReady({
  reason,
  clubName,
  crestUrl,
  internalHref,
}: {
  reason: ProposalNotReadyReason;
  clubName?: string | null;
  crestUrl?: string | null;
  /** Passed only when signed-in staff of the proposal's own club open the link. */
  internalHref?: string | null;
}) {
  const copy = COPY[reason];
  return (
    <div className="min-h-screen w-full bg-slate-50 flex items-center justify-center px-6 py-16">
      <div className="max-w-lg w-full rounded-2xl border border-slate-200 bg-white shadow-sm p-8 sm:p-10 text-center space-y-4">
        {crestUrl ? (
          <div className="flex justify-center">
            <Image
              src={crestUrl}
              alt={clubName ?? "Club"}
              width={64}
              height={64}
              className="h-16 w-16 object-contain"
            />
          </div>
        ) : null}
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-slate-900">{copy.titlePt}</h1>
          <p className="text-sm text-slate-500">{copy.titleEn}</p>
        </div>
        <p className="text-sm text-slate-700 leading-relaxed">{copy.body}</p>
        {internalHref ? (
          <div className="pt-2">
            <a
              href={internalHref}
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors"
            >
              Open internal view →
            </a>
          </div>
        ) : null}
        {clubName ? (
          <p className="text-xs text-slate-400 pt-2">{clubName}</p>
        ) : null}
      </div>
    </div>
  );
}
