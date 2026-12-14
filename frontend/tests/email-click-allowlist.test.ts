import test from "node:test";
import assert from "node:assert/strict";
import { urlAllowedInEmail, urlsInEmailBody } from "../lib/email/click-allowlist";

const EMAIL_ID = "11111111-1111-1111-1111-111111111111";
const PROPOSAL = "https://sponsorship.coritiba.com.br/proposals/view/abc";

test("urlsInEmailBody collects href destinations and decoded click wrappers", () => {
  const html = `
    <a href="${PROPOSAL}">proposta</a>
    <a href="/api/emails/${EMAIL_ID}/click?url=${encodeURIComponent("https://wa.me/5511999")}">wa</a>
  `;
  const set = urlsInEmailBody({ id: EMAIL_ID, body_html: html, body_text: null });
  assert.ok(set.has(PROPOSAL));
  assert.ok([...set].some((u) => u.startsWith("https://wa.me/")));
});

test("urlAllowedInEmail allows a link present in the email", () => {
  const email = {
    id: EMAIL_ID,
    body_html: `<p><a href="${PROPOSAL}">Ver</a></p>`,
    body_text: PROPOSAL,
  };
  assert.equal(urlAllowedInEmail(email, PROPOSAL), true);
});

test("urlAllowedInEmail rejects an unrelated destination", () => {
  const email = {
    id: EMAIL_ID,
    body_html: `<a href="${PROPOSAL}">Ver</a>`,
    body_text: "",
  };
  assert.equal(urlAllowedInEmail(email, "https://evil.example/phish"), false);
});

test("urlAllowedInEmail rejects non-http schemes", () => {
  const email = {
    id: EMAIL_ID,
    body_html: `<a href="javascript:alert(1)">x</a>`,
    body_text: "",
  };
  assert.equal(urlAllowedInEmail(email, "javascript:alert(1)"), false);
});
