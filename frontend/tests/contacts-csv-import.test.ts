import { test } from "node:test";
import assert from "node:assert/strict";
import { parseContactsCsv } from "../lib/contacts/csv-import";

test("a file saved by Excel (byte-order mark, semicolons, E-mail header) is read", () => {
  const csv = "\uFEFFNome;E-mail;Cargo;Empresa;Seniority\r\nMaria Silva;Maria@Empresa.com.br;Diretora;Empresa X;Director\r\n";
  const { rows, hasEmailColumn } = parseContactsCsv(csv);
  assert.equal(hasEmailColumn, true);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].email, "maria@empresa.com.br");
  assert.equal(rows[0].full_name, "Maria Silva");
  assert.equal(rows[0].title, "Diretora");
  assert.equal(rows[0].company_name, "Empresa X");
  assert.equal(rows[0].seniority, "director");
});

test("quoted commas and doubled quotes stay inside the field", () => {
  const { rows } = parseContactsCsv('email,full_name,notes\na@b.com,"Silva, Maria","said ""hello"""\n');
  assert.equal(rows[0].full_name, "Silva, Maria");
  assert.equal(rows[0].notes, 'said "hello"');
});

test("rows without an email are kept with their file line number", () => {
  const { rows } = parseContactsCsv("email,full_name\n,No Email One\nx@y.com,Has Email\n\n,No Email Two\n");
  assert.deepEqual(rows.map((r) => [r.line, r.email]), [[2, ""], [3, "x@y.com"], [5, ""]]);
});

test("a header without an email column is reported", () => {
  const { hasEmailColumn, rows } = parseContactsCsv("name,company\nMaria,X\n");
  assert.equal(hasEmailColumn, false);
  assert.equal(rows.length, 1);
});

test("c-level seniority written with a space or hyphen is understood", () => {
  const { rows } = parseContactsCsv("email,seniority\na@b.com,C-Level\nc@d.com,c level\n");
  assert.deepEqual(rows.map((r) => r.seniority), ["c_level", "c_level"]);
});

import { parseCompaniesCsv } from "../lib/contacts/csv-import";

test("a company file from Excel (semicolons, Empresa / Site / Setor) is read and keeps real line numbers", () => {
  const csv = "\uFEFFEmpresa;Setor;Site;Pais\r\nAlfa Ltda;Tecnologia;https://alfa.com.br;BR\r\n\r\n;Varejo;;\r\nBeta SA;;;\r\n";
  const { rows, hasNameColumn } = parseCompaniesCsv(csv);
  assert.equal(hasNameColumn, true);
  assert.deepEqual(rows.map((r) => [r.line, r.company_name]), [[2, "Alfa Ltda"], [4, ""], [5, "Beta SA"]]);
  assert.equal(rows[0].industry, "Tecnologia");
  assert.equal(rows[0].website, "https://alfa.com.br");
  assert.equal(rows[2].country, "BR");
});

test("a company file with no name column is flagged", () => {
  assert.equal(parseCompaniesCsv("industry,website\nTech,https://a.com\n").hasNameColumn, false);
});
