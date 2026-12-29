import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const config = fs.readFileSync(path.join(__dirname, "..", "next.config.mjs"), "utf8");

test("next.config sets the basic security headers on every path and no CSP", () => {
  assert.match(config, /source:\s*"\/:path\*"/);
  assert.match(config, /key:\s*"Strict-Transport-Security",\s*value:\s*"max-age=31536000"/);
  assert.match(config, /key:\s*"X-Content-Type-Options",\s*value:\s*"nosniff"/);
  assert.match(config, /key:\s*"Referrer-Policy",\s*value:\s*"strict-origin-when-cross-origin"/);
  assert.match(config, /key:\s*"Permissions-Policy",\s*value:\s*"camera=\(\), microphone=\(\), geolocation=\(\)"/);
  assert.match(config, /key:\s*"X-Frame-Options",\s*value:\s*"SAMEORIGIN"/);
  assert.doesNotMatch(config, /Content-Security-Policy/);
  assert.doesNotMatch(config, /fullscreen/);
});
