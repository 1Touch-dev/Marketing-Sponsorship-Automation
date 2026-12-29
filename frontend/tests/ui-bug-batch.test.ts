import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.join(__dirname, "..");
const source = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

test("email body and HTML preview wrap long lines", () => {
  const page = source("app/emails/[id]/page.tsx");
  assert.match(page, /whitespace-pre-wrap break-words text-sm/);
  assert.match(page, /whitespace-pre-wrap break-all/);
});

test("page entrance animation does not pin fixed dialogs, and the A/B dialog can scroll", () => {
  const css = source("app/globals.css");
  const keyframes = css.slice(css.indexOf("@keyframes fadeSlideIn"), css.indexOf("/* Card hover lift effect */"));
  assert.match(keyframes, /from \{ opacity: 0; \}/);
  assert.match(keyframes, /to\s+\{ opacity: 1; \}/);
  assert.doesNotMatch(keyframes, /transform/);
  assert.match(source("app/proposals/[id]/ab-test-panel.tsx"), /max-h-\[90vh\] overflow-y-auto/);
});

test("campaign A/B picker can clear a selected campaign", () => {
  const form = source("components/campaigns/campaign-ab-create-form.tsx");
  assert.match(form, /onChange\(""\)/);
  assert.match(form, /setQuery\(""\)/);
  assert.match(form, /data-testid=\{`\$\{id\}-clear`\}/);
});

test("A/B actions show a readable message instead of JSON", () => {
  const actions = source("components/emails/email-ab-actions.tsx");
  assert.doesNotMatch(actions, /JSON\.stringify\(json\.data\)/);
  assert.match(actions, /Winner \$\{winner\} picked/);
  assert.match(actions, /setMsg\(actionMessage\(path, body, json\.data\)\)/);
});
