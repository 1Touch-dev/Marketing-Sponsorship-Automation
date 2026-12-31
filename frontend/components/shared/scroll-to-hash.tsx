"use client";

import { useEffect } from "react";

/**
 * Brings the element named in the address (#interest) into view once the page is laid out.
 * The browser's own jump happens too early on long pages, so the page stayed at the top.
 */
export function ScrollToHash() {
  useEffect(() => {
    const id = window.location.hash.replace(/^#/, "");
    if (!id) return;
    const go = () => document.getElementById(decodeURIComponent(id))?.scrollIntoView({ block: "start" });
    const timers = [window.setTimeout(go, 150), window.setTimeout(go, 900)];
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, []);
  return null;
}
