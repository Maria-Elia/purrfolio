import { useSyncExternalStore } from "react";
import type { PublicSettings } from "../api/client";

export type Analytics = NonNullable<PublicSettings["analytics"]>;

/** The visitor's answer, kept in the browser (§ 25(2) no. 2 TDDDG: needed to respect it). */
interface Answer {
  analytics: boolean;
  at: string;
}

const KEY = "consent";
const SCRIPT_ID = "purrfolio-analytics";

let answer: Answer | null = read();
let reopened = false;
const listeners = new Set<() => void>();

function read(): Answer | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "null") as Answer | null;
    return typeof value?.analytics === "boolean" ? value : null;
  } catch {
    return null;
  }
}

function changed() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** null: not asked yet. */
export function useConsent(): { allowed: boolean | null; asking: boolean } {
  const allowed = useSyncExternalStore(subscribe, () => answer?.analytics ?? null);
  const asking = useSyncExternalStore(subscribe, () => reopened || answer === null);
  return { allowed, asking };
}

export function answerConsent(analytics: boolean): void {
  answer = { analytics, at: new Date().toISOString() };
  localStorage.setItem(KEY, JSON.stringify(answer));
  reopened = false;
  if (!analytics) stopAnalytics();
  changed();
}

/** Shows the banner again, so a visitor can change their mind as easily as they decided. */
export function askAgain(): void {
  reopened = true;
  changed();
}

declare global {
  interface Window {
    goatcounter?: { no_onload?: boolean; count?: (vars: { path: string }) => void };
  }
}

/** Only after consent. Plausible and Umami count page changes by themselves, GoatCounter by `countPage`. */
export function startAnalytics(analytics: Analytics): void {
  // Both scripts read these to skip counting; a visitor who said yes again is counted again.
  localStorage.removeItem("plausible_ignore");
  localStorage.removeItem("umami.disabled");
  if (document.getElementById(SCRIPT_ID)) return;
  const script = document.createElement("script");
  script.id = SCRIPT_ID;
  script.defer = true;
  script.src = analytics.script_url;
  if (analytics.provider === "plausible") script.dataset.domain = analytics.site_id;
  else if (analytics.provider === "umami") script.dataset.websiteId = analytics.site_id;
  else {
    // The app says itself when a page is shown, also the first one.
    window.goatcounter = { no_onload: true };
    script.dataset.goatcounter = analytics.site_id;
  }
  document.head.append(script);
}

/** GoatCounter only: counts one page, once its script is there (it loads after consent). */
export function countPage(path: string, tries = 20): void {
  if (answer?.analytics !== true) return;
  const count = window.goatcounter?.count;
  if (count) count({ path });
  else if (tries > 0) setTimeout(() => countPage(path, tries - 1), 250);
}

/** A loaded script stays in memory until the page reloads; these flags make it stop counting. */
function stopAnalytics(): void {
  document.getElementById(SCRIPT_ID)?.remove();
  localStorage.setItem("plausible_ignore", "true");
  localStorage.setItem("umami.disabled", "1");
}

/** Tests start from a fresh browser. */
export function resetConsentForTests(): void {
  answer = read();
  reopened = false;
}
