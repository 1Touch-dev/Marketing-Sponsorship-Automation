import test from "node:test";
import assert from "node:assert/strict";
import { ApifyAuthError, ApifyConfigError, ApifyRunError, apifyFailureKind } from "../lib/intelligence/apify";
import { batchSearchGoogle, summarizeApifyFailure, type GoogleSearchResult } from "../lib/intelligence/google-search";
import { isUsableCachedDiscovery, shouldPersistDiscovery } from "../lib/intelligence/discovery-persist";

const result = (over: { hits?: number; error?: GoogleSearchResult["metadata"]["error"] } = {}): GoogleSearchResult => ({
  query: "q",
  organic_results: Array.from({ length: over.hits ?? 0 }, (_, i) => ({ title: "t", url: `https://x${i}.test`, description: "", position: i + 1 })),
  related_searches: [],
  keywords: [],
  ads: [],
  people_also_ask: [],
  metadata: { actor_used: "none", from_cache: false, searched_at: "2026-12-21T00:00:00Z", ...(over.error ? { error: over.error } : {}) },
});

test("apifyFailureKind tells a missing token, a rejected token and other failures apart", () => {
  assert.equal(apifyFailureKind(new ApifyConfigError("APIFY_API_TOKEN is not configured")), "missing_token");
  assert.equal(apifyFailureKind(new ApifyAuthError("rejected")), "auth");
  assert.equal(apifyFailureKind(Object.assign(new Error("User was not found or authentication token is not valid"), { statusCode: 401 })), "auth");
  assert.equal(apifyFailureKind(Object.assign(new Error("forbidden"), { statusCode: 403 })), "auth");
  assert.equal(apifyFailureKind(Object.assign(new Error("rate limited"), { statusCode: 429 })), "failed");
  assert.equal(apifyFailureKind(new ApifyRunError("timed out")), "failed");
  assert.equal(apifyFailureKind("boom"), "failed");
  assert.equal(apifyFailureKind(null), "failed");
});

test("summarizeApifyFailure is null when any query found results or nothing failed", () => {
  assert.equal(summarizeApifyFailure([result({ hits: 2 }), result({ error: { kind: "auth", message: "x" } })]), null);
  assert.equal(summarizeApifyFailure([result(), result()]), null);
  assert.equal(summarizeApifyFailure([]), null);
});

test("summarizeApifyFailure prefers a token problem over other failures", () => {
  const auth = summarizeApifyFailure([result({ error: { kind: "failed", message: "x" } }), result({ error: { kind: "auth", message: "y" } })]);
  assert.equal(auth?.kind, "auth");
  assert.match(auth!.message, /rejected the API token/);
  const missing = summarizeApifyFailure([result({ error: { kind: "failed", message: "x" } }), result({ error: { kind: "missing_token", message: "y" } })]);
  assert.equal(missing?.kind, "missing_token");
  assert.equal(summarizeApifyFailure([result({ error: { kind: "failed", message: "x" } })])?.kind, "failed");
});

test("summarizeApifyFailure never echoes the raw error, which could carry the token", () => {
  const secret = "apify_api_SECRETVALUE123";
  const out = summarizeApifyFailure([result({ error: { kind: "auth", message: `bad token ${secret}` } })]);
  assert.ok(out && !out.message.includes(secret));
});

test("batchSearchGoogle stops after the first round when the token is missing", async () => {
  const saved = process.env.APIFY_API_TOKEN;
  delete process.env.APIFY_API_TOKEN;
  try {
    const started = Date.now();
    const out = await batchSearchGoogle(["a", "b", "c", "d", "e", "f"]);
    assert.equal(out.length, 6);
    assert.deepEqual(out.map((r) => r.query), ["a", "b", "c", "d", "e", "f"]);
    assert.ok(out.every((r) => r.metadata.error?.kind === "missing_token"));
    // the 500 ms pause between rounds is skipped when it stops early
    assert.ok(Date.now() - started < 450);
    assert.equal(summarizeApifyFailure(out)?.kind, "missing_token");
  } finally {
    if (saved !== undefined) process.env.APIFY_API_TOKEN = saved;
  }
});

test("shouldPersistDiscovery only saves a live run that found competitors", () => {
  const live = { competitors: [{ name: "A" }], apify_used: true, apify_error: null };
  assert.equal(shouldPersistDiscovery(live), true);
  assert.equal(shouldPersistDiscovery({ ...live, competitors: [] }), false);
  assert.equal(shouldPersistDiscovery({ ...live, apify_used: false }), false);
  assert.equal(shouldPersistDiscovery({ ...live, apify_error: { kind: "auth", message: "x" } }), false);
  assert.equal(shouldPersistDiscovery(null), false);
});

test("isUsableCachedDiscovery ignores empty and AI-only caches saved before the rule", () => {
  assert.equal(isUsableCachedDiscovery({ competitors: [], apify_used: true }), false);
  assert.equal(isUsableCachedDiscovery({ competitors: [{ name: "A" }], apify_used: false }), false);
  assert.equal(isUsableCachedDiscovery({ competitors: [{ name: "A" }], apify_used: true }), true);
});
