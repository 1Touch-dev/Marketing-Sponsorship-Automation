/**
 * Exact-count Email A/B assignment: dedupe → seeded shuffle → holdout → A/B split.
 * One address is never in both variants or in both test and holdout.
 */

export type AbVariant = "A" | "B";
export type AbWave = "test" | "holdout";

export type RecipientInput = {
  email: string;
  contact_id?: string | null;
  company_id?: string | null;
  first_name?: string | null;
};

export type AssignmentPlan = {
  email: string;
  contact_id: string | null;
  company_id: string | null;
  first_name: string | null;
  variant: AbVariant | null;
  wave: AbWave;
};

/** Mulberry32 PRNG from a string seed (test id). */
export function seededRandom(seed: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let t = h >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/** Keep first occurrence; case-insensitive. */
export function dedupeRecipients(list: RecipientInput[]): RecipientInput[] {
  const seen = new Set<string>();
  const out: RecipientInput[] = [];
  for (const r of list) {
    const email = normalizeEmail(r.email);
    if (!email || !email.includes("@")) continue;
    if (seen.has(email)) continue;
    seen.add(email);
    out.push({
      email,
      contact_id: r.contact_id ?? null,
      company_id: r.company_id ?? null,
      first_name: r.first_name?.trim() || null,
    });
  }
  return out;
}

export function seededShuffle<T>(items: T[], seed: string): T[] {
  const arr = items.slice();
  const rand = seededRandom(seed);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Exact A/B counts for the test wave (already excluding holdout).
 * remaining=1 → A only; remaining≥2 and percent_a in (0,100) → both get ≥1.
 */
export function exactAbCounts(remaining: number, percentA: number): { nA: number; nB: number } {
  if (remaining <= 0) return { nA: 0, nB: 0 };
  if (remaining === 1) return { nA: 1, nB: 0 };
  const pct = Math.max(0, Math.min(100, percentA));
  if (pct === 0) return { nA: 0, nB: remaining };
  if (pct === 100) return { nA: remaining, nB: 0 };
  let nA = Math.round((remaining * pct) / 100);
  if (nA < 1) nA = 1;
  if (nA > remaining - 1) nA = remaining - 1;
  return { nA, nB: remaining - nA };
}

export function planAssignments(opts: {
  testId: string;
  recipients: RecipientInput[];
  percentA?: number;
  holdoutPct?: number;
}): AssignmentPlan[] {
  const percentA = opts.percentA ?? 50;
  const holdoutPct = Math.max(0, Math.min(100, opts.holdoutPct ?? 20));
  const deduped = dedupeRecipients(opts.recipients);
  const shuffled = seededShuffle(deduped, opts.testId);
  const n = shuffled.length;
  const holdoutN = Math.floor((n * holdoutPct) / 100);
  const holdout = shuffled.slice(0, holdoutN);
  const testPool = shuffled.slice(holdoutN);
  const { nA } = exactAbCounts(testPool.length, percentA);

  const plans: AssignmentPlan[] = [];
  for (const r of holdout) {
    plans.push({
      email: r.email,
      contact_id: r.contact_id ?? null,
      company_id: r.company_id ?? null,
      first_name: r.first_name ?? null,
      variant: null,
      wave: "holdout",
    });
  }
  testPool.forEach((r, i) => {
    plans.push({
      email: r.email,
      contact_id: r.contact_id ?? null,
      company_id: r.company_id ?? null,
      first_name: r.first_name ?? null,
      variant: i < nA ? "A" : "B",
      wave: "test",
    });
  });
  return plans;
}
