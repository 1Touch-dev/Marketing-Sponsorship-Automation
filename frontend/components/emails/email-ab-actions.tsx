"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { EmailAbResults } from "./email-ab-results";

type Detail = {
  test: {
    id: string;
    status: string;
    winner: "A" | "B" | null;
    test_approved_at: string | null;
    winner_approved_at: string | null;
    subject_a: string;
    subject_b: string;
  };
  counts: Record<string, number>;
  metrics: {
    A: Parameters<typeof EmailAbResults>[0]["metrics"]["A"];
    B: Parameters<typeof EmailAbResults>[0]["metrics"]["B"];
    reply_sync_ran: boolean;
  };
  suggestion: { canSuggest: boolean; suggested: "A" | "B" | null; reason: string };
};

function actionMessage(path: string, body: unknown, data: unknown): string {
  const row = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  if (path === "send-test" || path === "send-winner") {
    if (row && typeof row.sent === "number") {
      return `Sent ${row.sent}, skipped ${row.skipped ?? 0}, failed ${row.failed ?? 0}. ${row.remaining_queued ?? 0} remaining. Cap ${row.cap ?? "—"}.`;
    }
    return "Send finished.";
  }
  if (path === "pick-winner") {
    const winner = body && typeof body === "object" && "winner" in body ? (body as { winner?: string }).winner : null;
    return winner === "A" || winner === "B" ? `Winner ${winner} picked.` : "Winner picked.";
  }
  if (path === "approve-test") return "Test wave approved.";
  if (path === "approve-winner") return "Winner wave approved.";
  if (path === "stop") return "Test stopped.";
  if (path === "retry-failed") {
    const n = row && typeof row.requeued === "number" ? row.requeued : null;
    return n == null ? "Failed emails requeued." : `Requeued ${n} failed email${n === 1 ? "" : "s"}.`;
  }
  return "Done.";
}

export function EmailAbActions({ detail }: { detail: Detail }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [winner, setWinner] = useState<"A" | "B">(detail.test.winner ?? "A");

  async function call(path: string, body?: unknown) {
    setBusy(path);
    setErr(null);
    setMsg(null);
    try {
      const res = await fetch(`/api/emails/ab-tests/${detail.test.id}/${path}`, {
        method: "POST",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(json.error ?? `Failed (${res.status})`);
        return;
      }
      setMsg(actionMessage(path, body, json.data));
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const t = detail.test;
  const testQueued = detail.counts.test_queued ?? 0;
  const canSendTest =
    !!t.test_approved_at &&
    t.status !== "stopped" &&
    t.status !== "draft" &&
    testQueued > 0;

  return (
    <div className="space-y-6" data-testid="email-ab-actions">
      <div className="rounded-lg border bg-card p-4 text-sm">
        <div className="mb-2 font-medium">Status: {t.status}</div>
        <div className="text-muted-foreground">
          Recipients {detail.counts.total} · test {detail.counts.test} · holdout {detail.counts.holdout} · A{" "}
          {detail.counts.A} · B {detail.counts.B} · queued {detail.counts.queued} · test queued{" "}
          {testQueued} · sent {detail.counts.sent}
        </div>
        <div className="mt-2 text-xs text-muted-foreground">
          A: {t.subject_a} · B: {t.subject_b}
        </div>
      </div>

      <EmailAbResults metrics={detail.metrics} suggestion={detail.suggestion} />

      <p className="text-xs text-muted-foreground" data-testid="email-ab-approve-hint">
        Approving unlocks send for the queued test wave ({testQueued} left). Recipients may be real company
        contacts — not only simulators. Blocked or opted-out addresses are checked again at send.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          data-testid="email-ab-approve-test"
          disabled={!!busy || !["draft", "stopped"].includes(t.status)}
          onClick={() => {
            if (
              !window.confirm(
                `Approve the test wave for ${detail.counts.test} recipient(s)? This unlocks sending to those addresses (including real contacts if you picked companies/contacts). Nothing is emailed until you click Send.`,
              )
            ) {
              return;
            }
            void call("approve-test");
          }}
        >
          {busy === "approve-test" ? "…" : "1. Approve test wave"}
        </Button>
        <Button
          data-testid="email-ab-send-test"
          variant="secondary"
          disabled={!!busy || !canSendTest}
          onClick={() => call("send-test")}
        >
          {busy === "send-test" ? "…" : "Send test batch"}
        </Button>
        <Button
          data-testid="email-ab-send-test-all"
          variant="secondary"
          disabled={!!busy || !canSendTest}
          onClick={() => call("send-test", { all: true })}
        >
          {busy === "send-test" ? "…" : "Send all remaining (test)"}
        </Button>
        <Button
          data-testid="email-ab-stop"
          variant="outline"
          disabled={!!busy || t.status === "completed"}
          onClick={() => call("stop")}
        >
          Stop
        </Button>
        <Button
          data-testid="email-ab-retry-failed"
          variant="outline"
          disabled={!!busy}
          onClick={() => call("retry-failed")}
        >
          Retry failed
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          className="rounded-md border bg-background px-2 py-1.5 text-sm"
          value={winner}
          onChange={(e) => setWinner(e.target.value as "A" | "B")}
          data-testid="email-ab-winner-select"
        >
          <option value="A">Winner A</option>
          <option value="B">Winner B</option>
        </select>
        <Button
          data-testid="email-ab-pick-winner"
          disabled={!!busy || !!t.winner_approved_at}
          onClick={() => call("pick-winner", { winner })}
        >
          Pick winner
        </Button>
        <Button
          data-testid="email-ab-approve-winner"
          disabled={!!busy || !t.winner || !["winner_selected", "stopped"].includes(t.status)}
          onClick={() => {
            const holdout = detail.counts.holdout ?? 0;
            if (
              !window.confirm(
                `Approve the winner wave for ${holdout} holdout recipient(s)? This unlocks sending the winning variant to those addresses (including real contacts if you picked companies/contacts). Nothing is emailed until you click Send.`,
              )
            ) {
              return;
            }
            void call("approve-winner");
          }}
        >
          2. Approve winner wave
        </Button>
        <Button
          data-testid="email-ab-send-winner"
          variant="secondary"
          disabled={!!busy || !t.winner_approved_at || t.status === "stopped" || t.status === "winner_selected"}
          onClick={() => call("send-winner")}
        >
          Send holdout batch
        </Button>
        <Button
          data-testid="email-ab-send-winner-all"
          variant="secondary"
          disabled={!!busy || !t.winner_approved_at || t.status === "stopped" || t.status === "winner_selected"}
          onClick={() => call("send-winner", { all: true })}
        >
          Send all remaining (holdout)
        </Button>
      </div>

      {err && (
        <p className="text-sm text-destructive" role="alert" data-testid="email-ab-error">
          {err}
        </p>
      )}
      {msg && (
        <p className="text-xs text-muted-foreground" data-testid="email-ab-msg">
          {msg}
        </p>
      )}
    </div>
  );
}
