/** Shared status/permission-adjacent guards for Email A/B routes (unit-tested). */

export function assertTestWaveSendable(test: {
  test_approved_at?: string | null;
  stop_requested_at?: string | null;
  status?: string;
}): { ok: true } | { ok: false; status: number; error: string; code: string } {
  if (!test.test_approved_at) {
    return { ok: false, status: 409, error: "Test wave is not approved. Approve it first.", code: "unapproved" };
  }
  if (test.stop_requested_at) {
    return { ok: false, status: 409, error: "Test was stopped. Re-approve the test wave to resume.", code: "stopped" };
  }
  if (!["test_approved", "sending", "running"].includes(String(test.status))) {
    return {
      ok: false,
      status: 409,
      error: `Cannot send test wave from status "${test.status}"`,
      code: "bad_status",
    };
  }
  return { ok: true };
}

export function assertWinnerWaveSendable(test: {
  winner_approved_at?: string | null;
  winner?: string | null;
  stop_requested_at?: string | null;
  status?: string;
}): { ok: true } | { ok: false; status: number; error: string; code: string } {
  if (!test.winner_approved_at || !test.winner) {
    return { ok: false, status: 409, error: "Winner wave is not approved. Approve it first.", code: "unapproved" };
  }
  if (test.stop_requested_at) {
    return { ok: false, status: 409, error: "Test was stopped. Re-approve the winner wave to resume.", code: "stopped" };
  }
  if (!["winner_approved", "sending", "running"].includes(String(test.status))) {
    return {
      ok: false,
      status: 409,
      error: `Cannot send winner wave from status "${test.status}"`,
      code: "bad_status",
    };
  }
  return { ok: true };
}

export function assertCanStop(test: { status?: string }): { ok: true } | { ok: false; status: number; error: string; code: string } {
  if (test.status === "completed") {
    return { ok: false, status: 409, error: "Test is already completed; cannot stop.", code: "already_completed" };
  }
  return { ok: true };
}

export function assertCanPickWinner(test: {
  winner_approved_at?: string | null;
}): { ok: true } | { ok: false; status: number; error: string; code: string } {
  if (test.winner_approved_at) {
    return {
      ok: false,
      status: 409,
      error: "Winner wave is already approved; pick-winner is locked.",
      code: "winner_locked",
    };
  }
  return { ok: true };
}

export function assertTestWaveTerminalForWinner(
  rows: Array<{ status: string }>,
): { ok: true } | { ok: false; status: number; error: string; code: string; remaining?: number } {
  const inFlight = rows.filter((r) => r.status === "queued" || r.status === "sending");
  if (inFlight.length > 0) {
    return {
      ok: false,
      status: 409,
      error: "Test wave is not finished. Wait until there are no queued/sending test recipients.",
      code: "test_wave_incomplete",
      remaining: inFlight.length,
    };
  }
  const terminal = rows.filter((r) => ["sent", "skipped", "failed", "cancelled"].includes(r.status));
  if (rows.length === 0 || terminal.length !== rows.length) {
    return { ok: false, status: 409, error: "Test wave has no terminal results yet.", code: "test_wave_incomplete" };
  }
  return { ok: true };
}

/** Approver gate: only send_proposal roles (admin/approver). */
export function assertIsApprover(role: string | null | undefined): { ok: true } | { ok: false; status: number; error: string; code: string } {
  if (role === "admin" || role === "approver") return { ok: true };
  return { ok: false, status: 403, error: "Forbidden", code: "non_approver" };
}
