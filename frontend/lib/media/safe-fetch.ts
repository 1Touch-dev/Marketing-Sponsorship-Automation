/**
 * Fetches a URL and follows redirects by hand, checking every hop. A plain `redirect: "error"` refuses all redirects, which
 * also refused a normal logo address that forwards to its real file (Google's favicon links do); following them blindly would
 * let a redirect point at the internal network. So each hop is checked with the same rule as the first address.
 */
export async function fetchFollowingSafeRedirects(
  url: URL,
  init: RequestInit,
  assertAllowed: (u: URL) => void,
  doFetch: typeof fetch = fetch,
  maxHops = 3,
): Promise<Response> {
  let current = url;
  for (let hop = 0; hop <= maxHops; hop++) {
    assertAllowed(current);
    const res = await doFetch(current, { ...init, redirect: "manual" });
    if (res.status < 300 || res.status >= 400 || res.status === 304) return res;
    const location = res.headers.get("location");
    if (!location) return res;
    current = new URL(location, current);
    if (current.protocol !== "https:" && current.protocol !== "http:") throw new Error("Redirect to an unsupported address");
  }
  throw new Error("Too many redirects");
}
