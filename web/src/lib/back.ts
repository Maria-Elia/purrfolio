import { useEffect } from "react";
import { useLocation, useNavigationType } from "react-router";

/** The pages of this visit, up to the next reload. The browser keeps its own list to itself. */
let trail: { key: string; path: string }[] = [];
let at = -1;

export function useTrail(): void {
  const { key, pathname } = useLocation();
  const type = useNavigationType();
  useEffect(() => {
    const page = { key, path: pathname };
    // React may run this twice for the same page.
    const known = trail.findIndex((other) => other.key === key);
    if (known !== -1) at = known;
    else if (type === "PUSH") trail = [...trail.slice(0, ++at), page];
    else if (type === "POP" || at === -1) {
      trail = [];
      at = 0;
    }
    trail[at] = page;
  }, [key, pathname, type]);
}

/** The page above this one. */
export function parentOf(path: string): string {
  const ask = /^(\/cats\/[^/]+)\/ask$/.exec(path);
  if (ask) return ask[1]!;
  if (/^\/my\/cats\/./.test(path)) return "/my/cats";
  if (/^\/threads\/./.test(path)) return "/threads";
  return "/";
}

/** Pages that list or show a cat lead to it, and back leads to them again. */
const LEADS_TO_CAT = /^\/$|^\/my\/cats\/[^/]+$|^\/threads\/[^/]+$/;
const LISTS = /^\/my\/cats(\/all|\/archive)?$/;

/**
 * Whether the page before is one that this page belongs to. Then going back there also keeps
 * its filters and scroll position. The account page, say, is not: nobody looks for it there.
 */
export function cameFromAbove(path: string, parent: string): boolean {
  const before = trail[at - 1]?.path;
  if (before === undefined) return false;
  if (before === parent) return true;
  if (/^\/cats\/[^/]+$/.test(path)) return LEADS_TO_CAT.test(before);
  if (/^\/my\/cats\/[^/]+$/.test(path) && !LISTS.test(path)) return LISTS.test(before);
  return false;
}
