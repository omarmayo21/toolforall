"use client";

import { useEffect } from "react";

// Adsterra popunder. Client-side only: the script is injected when the tool page
// mounts, and only when this visitor is actually going to see it, so no request
// is made on a page that is not eligible.
//
// Rules:
//   - at most one impression per visitor per tool, and a tool that already showed
//     it never shows it again for that visitor (localStorage, survives visits);
//   - a different tool still shows it, once;
//   - at most MAX_PER_VISIT impressions per visit (sessionStorage, resets when the
//     tab closes);
//   - tool pages only: this component is mounted by ToolPageTemplate and nowhere
//     else.
const POPUNDER_SRC = "https://abscloud.org/1/9a2adb7347a8097ae8e9f0dc07c97401";
const SEEN_TOOLS_KEY = "tfa:popunder:seen-tools";
const VISIT_COUNT_KEY = "tfa:popunder:visit-count";
const MAX_PER_VISIT = 6;

// Storage can throw (private mode, blocked cookies, quota), so every access is guarded:
// a visitor with no storage gets the per-visit cap only.
function readSeenTools(): string[] {
  try {
    const raw = window.localStorage.getItem(SEEN_TOOLS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function rememberTool(toolKey: string) {
  try {
    window.localStorage.setItem(SEEN_TOOLS_KEY, JSON.stringify([...readSeenTools(), toolKey]));
  } catch {
    // Ignore: without storage the visitor may see the same tool again later.
  }
}

function readVisitCount(): number {
  try {
    const raw = window.sessionStorage.getItem(VISIT_COUNT_KEY);
    const n = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function bumpVisitCount() {
  try {
    window.sessionStorage.setItem(VISIT_COUNT_KEY, String(readVisitCount() + 1));
  } catch {
    // Ignore: the cap then falls back to the per-tool rule only.
  }
}

export default function PopunderAd({ toolKey }: { toolKey: string }) {
  useEffect(() => {
    if (!toolKey) return;
    if (readVisitCount() >= MAX_PER_VISIT) return;
    if (readSeenTools().includes(toolKey)) return;

    const script = document.createElement("script");
    script.src = POPUNDER_SRC;
    script.async = true;
    // Cloudflare Rocket Loader would otherwise defer this script.
    script.setAttribute("data-cfasync", "false");
    // Count the impression as soon as the unit arrives, so closing the ad cannot
    // make it eligible again. A blocked or failed request marks nothing: that
    // visitor has not used up the tool, or their cap, on an ad they never saw.
    script.addEventListener(
      "load",
      () => {
        rememberTool(toolKey);
        bumpVisitCount();
      },
      { once: true },
    );
    // Adsterra asks for its popunder script in the document head.
    (document.head ?? document.body).appendChild(script);
  }, [toolKey]);

  return null;
}
