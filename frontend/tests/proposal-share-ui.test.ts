import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { shellMode } from "../lib/auth/shell-mode";
import { ToasterProvider } from "../components/ui/toaster";
import { ProposalShareButton } from "../app/proposals/[id]/proposal-share-button";

// tsconfig keeps jsx: "preserve", so tsx compiles components to React.createElement.
(globalThis as { React?: typeof React }).React = React;

const root = path.resolve(__dirname, "..");
const source = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

const noop = () => {};
const router = { back: noop, forward: noop, refresh: noop, push: noop, replace: noop, prefetch: noop } as unknown as AppRouterInstance;

function renderShare(props: { shareToken?: string | null; sponsorReady?: boolean; needsFreeze?: boolean }) {
  return renderToStaticMarkup(
    React.createElement(
      AppRouterContext.Provider,
      { value: router },
      React.createElement(
        ToasterProvider,
        null,
        React.createElement(ProposalShareButton, { proposalId: "prop-1", shareToken: null, ...props }),
      ),
    ),
  );
}

test("shellMode keeps public paths public and marks staff view and deck as fullscreen", () => {
  assert.equal(shellMode("/proposals/prop-1/view"), "staff-fullscreen");
  assert.equal(shellMode("/proposals/prop-1/deck"), "staff-fullscreen");
  assert.equal(shellMode("/proposals/prop-1"), "staff");
  assert.equal(shellMode("/proposals/prop-1/edit"), "staff");
  assert.equal(shellMode("/companies"), "staff");
  assert.equal(shellMode("/proposals/view/tok_abc"), "public");
  assert.equal(shellMode("/proposals/view/view"), "public");
  assert.equal(shellMode("/proposals/view/deck"), "public");
  assert.equal(shellMode("/login"), "public");
});

test("AppShell gives staff fullscreen pages the role provider and leaves public pages bare", () => {
  const shell = source("components/shared/app-shell.tsx");
  assert.match(shell, /shellMode\(pathname\)/);
  assert.match(shell, /if \(mode === "public"\) \{\s*return <>\{children\}<\/>;\s*\}/);
  assert.match(shell, /if \(mode === "staff-fullscreen"\) \{\s*return <UserRoleProvider>\{children\}<\/UserRoleProvider>;\s*\}/);
});

test("internal view uses a light fallback colour on its dark bar", () => {
  assert.match(source("app/proposals/[id]/view/share-link-display.tsx"), /fallbackClassName="text-xs text-amber-300"/);
  assert.match(source("app/proposals/[id]/freeze-wording-button.tsx"), /<span className=\{fallbackClassName\}>/);
});

test("proposals that are not sponsor-ready always offer Internal Preview", () => {
  for (const needsFreeze of [false, true]) {
    const html = renderShare({ sponsorReady: false, needsFreeze });
    assert.match(html, /Internal Preview/);
    assert.match(html, /href="\/proposals\/prop-1\/view"/);
    assert.doesNotMatch(html, /Revoke link/);
    assert.doesNotMatch(html, /Create Share Link/);
  }

  const withToken = renderShare({ sponsorReady: false, needsFreeze: true, shareToken: "tok_abc" });
  assert.match(withToken, /Internal Preview/);
  assert.match(withToken, /Revoke link/);
  assert.doesNotMatch(withToken, /\/proposals\/view\/tok_abc/);
});

test("Freeze to Share stays available beside Internal Preview", () => {
  // RoleGate renders nothing until the role loads, so the freeze control is checked in the source.
  const share = source("app/proposals/[id]/proposal-share-button.tsx");
  assert.match(share, /\{needsFreeze && \(\s*<FreezeWordingButton[\s\S]*?label="Freeze to Share"[\s\S]*?\/>\s*\)\}/);
});

test("sponsor-ready proposals show the public link without Internal Preview", () => {
  const html = renderShare({ sponsorReady: true, shareToken: "tok_abc" });
  assert.match(html, /\/proposals\/view\/tok_abc/);
  assert.doesNotMatch(html, /Internal Preview/);

  const noToken = renderShare({ sponsorReady: true });
  assert.match(noToken, /Create Share Link/);
  assert.doesNotMatch(noToken, /Internal Preview/);
});
