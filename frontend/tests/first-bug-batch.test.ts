import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.join(__dirname, "..");
const source = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

test("public and staff preview no longer open the placeholder WhatsApp number", () => {
  const publicPage = source("app/(public)/proposals/view/[token]/page.tsx");
  const staffPage = source("app/proposals/[id]/view/page.tsx");
  assert.doesNotMatch(publicPage, /5541999999999/);
  assert.doesNotMatch(staffPage, /5541999999999/);
  assert.match(publicPage, /href="#interesse"/);
  assert.match(publicPage, /\{ctaText\}/);
});

test("staff preview sends Tenho Interesse to the public interest form when the proposal is share-ready", () => {
  const staffPage = source("app/proposals/[id]/view/page.tsx");
  assert.match(staffPage, /\{sponsorReady && p\.share_token && \(/);
  assert.match(staffPage, /href=\{`\/proposals\/view\/\$\{p\.share_token\}#interesse`\}/);
});

test("Add Lead opens the new company page", () => {
  const pipeline = source("app/pipeline/page.tsx");
  assert.match(pipeline, /href="\/companies\/new"/);
  assert.match(pipeline, /Add Lead/);
});

test("View all proposals filters by company id", () => {
  const companyPage = source("app/companies/[id]/page.tsx");
  assert.match(companyPage, /href=\{`\/proposals\?company=\$\{company\.id\}`\}/);
  assert.doesNotMatch(companyPage, /proposals\?company=\$\{encodeURIComponent\(company\.company_name\)\}/);
});

test("bulk approve can clear the selection", () => {
  const client = source("app/proposals/bulk-approve/bulk-approve-client.tsx");
  assert.match(client, /function clearSelection\(\)/);
  assert.match(client, /setSelected\(new Set\(\)\)/);
  assert.match(client, /Limpar seleção/);
  assert.match(client, /onClick=\{clearSelection\}/);
  assert.match(client, /disabled=\{selected\.size === 0\}/);
});
