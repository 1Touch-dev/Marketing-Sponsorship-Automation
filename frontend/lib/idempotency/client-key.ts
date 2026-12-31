/**
 * A form keeps one Idempotency-Key for as long as it sends the same request (a retry after a dropped connection must not
 * create a second record), but the server refuses a key reused for a different request. So when the person has fixed a field
 * and sends again, the body is different and a new key is needed.
 */
export type AttemptKey = { key: string; body: string | null };

export function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `key-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function keyForBody(prev: AttemptKey, body: string, make: () => string = newKey): AttemptKey {
  if (prev.body === null || prev.body === body) return { key: prev.key, body };
  return { key: make(), body };
}
