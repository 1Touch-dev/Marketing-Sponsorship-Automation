import test from "node:test";
import assert from "node:assert/strict";
import { replaceTemplateVariables } from "../lib/email/template-engine";
import {
  barterEmailPrompt,
  followupEmailPrompt,
  negotiationEmailPrompt,
  outreachEmailPrompt,
} from "../lib/bedrock/prompts";

const emptyContact = {
  company_name: "Acme",
  contact_name: "",
  contact_title: "",
  proposal_summary: "summary",
  proposal_link: "https://example.com/p",
  sender_name: "Ana",
  sender_title: "Gerente",
};

test("replaceTemplateVariables drops space before comma when contact_name is empty", () => {
  const out = replaceTemplateVariables("Prezado(a) {{contact_name}},", emptyContact);
  assert.equal(out, "Prezado(a),");
});

test("replaceTemplateVariables keeps a named greeting intact", () => {
  const out = replaceTemplateVariables("Prezado(a) {{contact_name}},", {
    ...emptyContact,
    contact_name: "Bruno",
  });
  assert.equal(out, "Prezado(a) Bruno,");
});

test("replaceTemplateVariables does not collapse CSS spacing", () => {
  const html = `<style>.card .title{margin:0 .5em}</style><p>Prezado(a) {{contact_name}},</p>`;
  const out = replaceTemplateVariables(html, emptyContact);
  assert.match(out, /\.card \.title/);
  assert.match(out, /margin:0 \.5em/);
  assert.match(out, /Prezado\(a\),/);
});

test("replaceTemplateVariables strips empty anchors and dangling link labels when proposal_link is empty", () => {
  const noLink = { ...emptyContact, contact_name: "Bruno", proposal_link: "" };

  const introHtml = `<p>Prezado(a) {{contact_name}},</p><p>Confira todos os detalhes na proposta completa: <a href="{{proposal_link}}">{{proposal_link}}</a></p><p>Atenciosamente,<br/>{{sender_name}}</p>`;
  const renderedIntroHtml = replaceTemplateVariables(introHtml, noLink);
  assert.doesNotMatch(renderedIntroHtml, /<a\b/i);
  assert.doesNotMatch(renderedIntroHtml, /proposta completa:/i);
  assert.match(renderedIntroHtml, /Prezado\(a\) Bruno,/);
  assert.match(renderedIntroHtml, /Atenciosamente/);

  const negHtml = `<p>Que tal marcarmos 15 minutos para alinharmos as condições? Proposta atual: <a href="{{proposal_link}}">{{proposal_link}}</a></p>`;
  assert.equal(
    replaceTemplateVariables(negHtml, noLink),
    `<p>Que tal marcarmos 15 minutos para alinharmos as condições?</p>`,
  );

  const introText = "Prezado(a) {{contact_name}},\n\n{{proposal_summary}}\n\nConfira a proposta: {{proposal_link}}\n\nAtenciosamente,\n{{sender_name}}";
  const renderedIntroText = replaceTemplateVariables(introText, noLink);
  assert.doesNotMatch(renderedIntroText, /Confira a proposta:/);
  assert.match(renderedIntroText, /Atenciosamente,\nAna/);

  const negText = "Prezado(a) {{contact_name}}, podemos ajustar escopo para {{company_name}}. Proposta: {{proposal_link}}";
  assert.equal(
    replaceTemplateVariables(negText, noLink),
    "Prezado(a) Bruno, podemos ajustar escopo para Acme.",
  );

  // Non-empty proposal_link remains intact
  const withLinkHtml = replaceTemplateVariables(introHtml, {
    ...noLink,
    proposal_link: "https://example.com/proposals/view/tok1",
  });
  assert.match(withLinkHtml, /<a href="https:\/\/example\.com\/proposals\/view\/tok1">/);
});

test("replaceTemplateVariables keeps a heading before a list and drops only the link line when proposal_link is empty", () => {
  const noLink = { ...emptyContact, contact_name: "Bruno", proposal_link: "" };
  const outputs: string[] = [];
  const render = (tpl: string) => {
    const out = replaceTemplateVariables(tpl, noLink);
    outputs.push(out);
    return out;
  };

  const listHtml = `<p>Nossos pacotes incluem:</p><ul><li>Placa LED</li><li>Camisa</li></ul><p>Confira a proposta: <a href="{{proposal_link}}">{{proposal_link}}</a></p>`;
  assert.equal(render(listHtml), `<p>Nossos pacotes incluem:</p><ul><li>Placa LED</li><li>Camisa</li></ul>`);

  const listText = "Nossos pacotes incluem:\n- Placa LED\n- Camisa\n\nConfira a proposta: {{proposal_link}}";
  assert.equal(render(listText), "Nossos pacotes incluem:\n- Placa LED\n- Camisa");

  assert.equal(render("Próximos passos:\n- Reunião"), "Próximos passos:\n- Reunião");
  assert.equal(render("<p>Próximos passos:</p><ul><li>Reunião</li></ul>"), "<p>Próximos passos:</p><ul><li>Reunião</li></ul>");

  assert.equal(render("Olá Bruno.\n\nConfira a proposta:\n{{proposal_link}}\n\nAtenciosamente,\nAna"), "Olá Bruno.\n\nAtenciosamente,\nAna");
  assert.equal(
    render(`<p>Olá Bruno.</p><p>Veja:</p><p><a href="{{proposal_link}}">{{proposal_link}}</a></p><p>Atenciosamente</p>`),
    `<p>Olá Bruno.</p><p>Atenciosamente</p>`,
  );

  assert.equal(render("Olá Bruno.\nConfira: [Link]\nAtenciosamente"), "Olá Bruno.\nAtenciosamente");
  assert.equal(render("Proposta {{link_proposta}} para Acme"), "Proposta para Acme");

  for (const out of outputs) assert.doesNotMatch(out, /\uE000/);

  const withLink = replaceTemplateVariables(listHtml, { ...noLink, proposal_link: "https://example.com/proposals/view/tok1" });
  assert.match(withLink, /<p>Nossos pacotes incluem:<\/p><ul>/);
  assert.match(withLink, /Confira a proposta: <a href="https:\/\/example\.com\/proposals\/view\/tok1">/);
  assert.match(
    replaceTemplateVariables("Confira: [Link]", { ...noLink, proposal_link: "https://example.com/p" }),
    /^Confira: https:\/\/example\.com\/p$/,
  );
});

test("email prompts omit proposal link instructions when proposalLink is empty", () => {
  const company = { company_name: "Acme" };
  for (const build of [outreachEmailPrompt, negotiationEmailPrompt, barterEmailPrompt]) {
    const withoutLink = build({
      company,
      proposalTitle: "Proposta 2027",
      proposalSummary: "Resumo",
      proposalLink: "",
    });
    assert.doesNotMatch(withoutLink.user, /Proposal link \(MUST appear in body\)/);
    assert.doesNotMatch(withoutLink.user, /Ver Proposta/);
    assert.match(withoutLink.system, /Do NOT include or invent any proposal URL or link/);

    const withLink = build({
      company,
      proposalTitle: "Proposta 2027",
      proposalSummary: "Resumo",
      proposalLink: "https://example.com/proposals/view/tok1",
    });
    assert.match(withLink.user, /Proposal link \(MUST appear in body\): https:\/\/example\.com\/proposals\/view\/tok1/);
  }

  const followupBlocked = followupEmailPrompt({
    company,
    previousSubject: "Parceria",
    previousBody: "Olá",
    daysSinceSent: 4,
    disallowProposalLinks: true,
  });
  assert.match(followupBlocked.system, /Do NOT include or invent any proposal URL or link/);
});
