import { ShieldCheck } from "lucide-react";

/**
 * Pattern 9 (master_report.md Section 8): surface human-in-the-loop in the UI.
 *
 * A single-company run always pauses for human proposal approval before
 * drafting an email. Pre-approved batch campaigns can skip that pause by
 * design. After a person approves send, outreach is delivered through Amazon
 * SES (MAIL_PROVIDER=ses).
 */
export function HumanInTheLoopBadge({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-600/30 bg-emerald-50 dark:bg-emerald-950/30 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
        <ShieldCheck className="h-3 w-3" />
        Human review before send
      </span>
    );
  }

  return (
    <div className="flex items-start gap-2 rounded-lg border border-emerald-600/30 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-400">
      <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
      <span>
        <strong>Human-in-the-loop by default.</strong> Running the agent on a single company
        always pauses here for a person to approve, edit, or reject the proposal before an email
        is drafted. Pre-approved batch campaigns can skip that pause by design. After approval,
        outreach is delivered through Amazon SES.
      </span>
    </div>
  );
}
