import { isPublicPath } from "./public-surface";

export type ShellMode = "public" | "staff-fullscreen" | "staff";

/** Which AppShell layout a path gets. Public paths win, so a share token named "view" or "deck" stays public. */
export function shellMode(pathname: string): ShellMode {
  if (isPublicPath(pathname)) return "public";
  if (/^\/proposals\/[^/]+\/(view|deck)$/.test(pathname)) return "staff-fullscreen";
  return "staff";
}
