import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { portalUrl } from "../lib/portal/redirect";

function withEnv(vars: Record<string, string | undefined>, fn: () => void) {
  const saved: Record<string, string | undefined> = {};
  for (const k of Object.keys(vars)) { saved[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  try { fn(); } finally { for (const k of Object.keys(saved)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } }
}

test("portal redirects use the public address, not the internal one the proxy passes in req.url", () => {
  withEnv({ APP_URL: "https://sponsorship.coritiba.com.br", NEXT_PUBLIC_APP_URL: undefined }, () => {
    const req = new Request("https://localhost:3000/api/portal/verify?token=abc");
    assert.equal(portalUrl(req, "/portal").toString(), "https://sponsorship.coritiba.com.br/portal");
    assert.equal(portalUrl(req, "/portal/login?error=expired").toString(), "https://sponsorship.coritiba.com.br/portal/login?error=expired");
    assert.equal(portalUrl(req, "/portal/login").toString(), "https://sponsorship.coritiba.com.br/portal/login");
  });
});

test("without APP_URL the forwarded proxy headers are used, still not req.url", () => {
  withEnv({ APP_URL: undefined, NEXT_PUBLIC_APP_URL: undefined }, () => {
    const req = new Request("https://localhost:3000/api/portal/verify", { headers: { "x-forwarded-proto": "https", "x-forwarded-host": "sponsorship.coritiba.com.br" } });
    assert.equal(portalUrl(req, "/portal").toString(), "https://sponsorship.coritiba.com.br/portal");
  });
});

test("the portal routes no longer build redirects from req.url", () => {
  for (const f of ["app/api/portal/verify/route.ts", "app/api/portal/logout/route.ts"]) {
    const src = fs.readFileSync(path.join(__dirname, "..", f), "utf8");
    assert.doesNotMatch(src, /new URL\([^)]*req\.url\)/, f);
    assert.match(src, /portalUrl\(req,/, f);
  }
});
