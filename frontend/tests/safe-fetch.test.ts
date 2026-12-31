import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchFollowingSafeRedirects } from "../lib/media/safe-fetch";

const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });
const noPrivate = (u: URL) => { if (u.hostname === "localhost") throw new Error("private"); };

test("a logo address that forwards to the real file is followed", async () => {
  const seen: string[] = [];
  const f = (async (u: URL) => { seen.push(String(u)); return seen.length === 1 ? redirect("https://cdn.x.com/logo.png") : new Response("ok"); }) as unknown as typeof fetch;
  const res = await fetchFollowingSafeRedirects(new URL("https://www.google.com/s2/favicons?domain=x.com"), {}, noPrivate, f);
  assert.equal(await res.text(), "ok");
  assert.deepEqual(seen, ["https://www.google.com/s2/favicons?domain=x.com", "https://cdn.x.com/logo.png"]);
});

test("a redirect into the private network is refused", async () => {
  const f = (async () => redirect("http://localhost:3000/secret")) as unknown as typeof fetch;
  await assert.rejects(fetchFollowingSafeRedirects(new URL("https://x.com/a"), {}, noPrivate, f), /private/);
});

test("a redirect loop stops", async () => {
  const f = (async () => redirect("https://x.com/a")) as unknown as typeof fetch;
  await assert.rejects(fetchFollowingSafeRedirects(new URL("https://x.com/a"), {}, noPrivate, f), /Too many/);
});
