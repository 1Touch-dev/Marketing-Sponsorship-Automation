import test from "node:test";
import assert from "node:assert/strict";
import { db } from "./helpers/fake-db";
import {
  DEFAULT_INTEREST_NOTIFY_EMAIL,
  buildInterestEmail,
  interestSubject,
  notifyInterestSubmitted,
  type InterestNotifyInput,
} from "../lib/proposals/interest-notify";

const T = "00000000-0000-0000-0000-000000000001";
const P = "11111111-1111-1111-1111-111111111111";
const NOW = new Date("2026-12-24T17:10:00Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();

type Sent = { tenantId: string; to: string; subject: string; bodyText: string; bodyHtml?: string; tag: string };
function sender() {
  const sent: Sent[] = [];
  const send = async (m: Sent) => { sent.push(m); return { provider: "ses" as const, messageId: "m-1" }; };
  return { sent, send };
}

function setup(opts: { title?: string; earlier?: Array<Record<string, unknown>>; missing?: string[] } = {}) {
  const stored = {
    id: "int-new", tenant_id: T, proposal_id: P, contact_name: "Ana Souza", contact_email: "ana@acme.test",
    contact_phone: "+55 41 99999-0000", company: "Acme", message: "mensagem secreta", variant: "A", created_at: NOW.toISOString(),
  };
  const sb = db(
    {
      proposals: [{ id: P, tenant_id: T, title: opts.title ?? "Coxa x Acme 2027" }],
      proposal_interests: [stored, ...(opts.earlier ?? [])],
    },
    { missing: opts.missing },
  );
  const input: InterestNotifyInput = {
    tenantId: T, proposalId: P, interestId: stored.id, email: stored.contact_email, contactName: stored.contact_name,
    company: stored.company, variant: "A", createdAt: stored.created_at, appUrl: "https://app.test",
  };
  return { sb, input };
}

test("subject and body carry the title, contact, company, Brazil time, variant and staff link", async () => {
  const { sb, input } = setup();
  const { sent, send } = sender();
  const r = await notifyInterestSubmitted(sb, input, { send: send as never, now: NOW, env: {} });
  assert.deepEqual(r, { sent: true });
  assert.equal(sent.length, 1);
  const m = sent[0];
  assert.equal(m.to, DEFAULT_INTEREST_NOTIFY_EMAIL);
  assert.equal(m.tag, "interest-notify");
  assert.equal(m.tenantId, T);
  assert.equal(m.subject, "Novo interesse: Coxa x Acme 2027");
  for (const body of [m.bodyText, m.bodyHtml ?? ""]) {
    assert.match(body, /Coxa x Acme 2027/);
    assert.match(body, /Ana Souza/);
    assert.match(body, /Acme/);
    assert.match(body, /24\/12\/2026 14:10 \(horário de Brasília\)/);
    assert.match(body, /Variante:(<\/strong>)? A/);
    assert.ok(body.includes(`https://app.test/proposals/${P}#interest`));
  }
});

test("phone, email address and message never appear in the email", async () => {
  const { sb, input } = setup();
  const { sent, send } = sender();
  await notifyInterestSubmitted(sb, input, { send: send as never, now: NOW, env: {} });
  const all = `${sent[0].subject}\n${sent[0].bodyText}\n${sent[0].bodyHtml}`;
  for (const secret of ["+55 41 99999-0000", "99999", "ana@acme.test", "mensagem secreta"]) {
    assert.equal(all.includes(secret), false, `leaked ${secret}`);
  }
});

test("the subject is one line and can never look like a reply", () => {
  assert.equal(interestSubject("Coxa\r\nx Acme\n2027"), "Novo interesse: Coxa x Acme 2027");
  assert.match(interestSubject("Re: proposta"), /^Novo interesse: /);
  assert.match(interestSubject("RES: proposta"), /^Novo interesse: /);
  assert.equal(interestSubject(""), "Novo interesse: Proposta");
  assert.ok(interestSubject("x".repeat(500)).length <= 150);
});

test("every form value is escaped in the HTML body", () => {
  const e = buildInterestEmail({
    title: "<b>A&B</b>", contactName: "<script>x</script>", company: "\"Acme\" & Co", createdAt: NOW.toISOString(), variant: null,
    link: "https://app.test/proposals/p#interest",
  });
  assert.ok(e.bodyHtml.includes("&lt;b&gt;A&amp;B&lt;/b&gt;"));
  assert.ok(e.bodyHtml.includes("&lt;script&gt;x&lt;/script&gt;"));
  assert.ok(e.bodyHtml.includes("&quot;Acme&quot; &amp; Co"));
  assert.equal(e.bodyHtml.includes("<script>"), false);
  assert.equal(e.bodyHtml.includes("<b>A&B</b>"), false);
});

test("company and variant lines are left out when absent", () => {
  const e = buildInterestEmail({ title: "T", contactName: "Ana", company: null, createdAt: NOW.toISOString(), variant: null, link: "https://app.test/x" });
  assert.equal(e.bodyText.includes("Empresa:"), false);
  assert.equal(e.bodyText.includes("Variante:"), false);
  assert.equal(e.bodyHtml.includes("Empresa:"), false);
});

test("a sender that throws does not reject, so the form still succeeds", async () => {
  const { sb, input } = setup();
  const r = await notifyInterestSubmitted(sb, input, {
    send: (async () => { throw new Error("SES down"); }) as never, now: NOW, env: {},
  });
  assert.deepEqual(r, { sent: false, reason: "failed" });
});

test("the same address on the same proposal within 10 minutes is not emailed twice", async () => {
  const { sb, input } = setup({ earlier: [{ id: "int-old", tenant_id: T, proposal_id: P, contact_email: "ana@acme.test", created_at: ago(5) }] });
  const { sent, send } = sender();
  const r = await notifyInterestSubmitted(sb, input, { send: send as never, now: NOW, env: {} });
  assert.deepEqual(r, { sent: false, reason: "duplicate" });
  assert.equal(sent.length, 0);
});

test("older, other-proposal and other-address submissions do not count as duplicates, nor does the row itself", async () => {
  const earlier = [
    { id: "int-11m", tenant_id: T, proposal_id: P, contact_email: "ana@acme.test", created_at: ago(11) },
    { id: "int-other-p", tenant_id: T, proposal_id: "22222222-2222-2222-2222-222222222222", contact_email: "ana@acme.test", created_at: ago(2) },
    { id: "int-other-e", tenant_id: T, proposal_id: P, contact_email: "bia@acme.test", created_at: ago(2) },
  ];
  const { sb, input } = setup({ earlier });
  const { sent, send } = sender();
  const r = await notifyInterestSubmitted(sb, input, { send: send as never, now: NOW, env: {} });
  assert.deepEqual(r, { sent: true });
  assert.equal(sent.length, 1);
});

test("a failed duplicate lookup still sends the email", async () => {
  const { sb, input } = setup({ missing: ["proposal_interests"] });
  const { sent, send } = sender();
  const r = await notifyInterestSubmitted(sb, input, { send: send as never, now: NOW, env: {} });
  assert.deepEqual(r, { sent: true });
  assert.equal(sent[0].subject, "Novo interesse: Coxa x Acme 2027");
});

test("INTEREST_NOTIFY_EMAIL overrides the recipient", async () => {
  const { sb, input } = setup();
  const { sent, send } = sender();
  await notifyInterestSubmitted(sb, input, { send: send as never, now: NOW, env: { INTEREST_NOTIFY_EMAIL: " outro@club.test " } });
  assert.equal(sent[0].to, "outro@club.test");
});
