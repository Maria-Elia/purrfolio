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
  const history = /^\/admin(\/cats\/[^/]+)\/history$/.exec(path);
  if (history) return `/my${history[1]}`;
  if (path === "/admin/team/invite") return "/admin/team";
  if (/^\/admin\/./.test(path)) return "/admin";
  if (/^\/my\/cats\/./.test(path)) return "/my/cats";
  if (/^\/threads\/./.test(path)) return "/threads";
  return "/";
}

const CAT = /^\/my\/cats\/(?!(all|archive|new)$)[^/]+$/;

/** Pages that can be reached from more than one place, and those places. */
const ALSO_ABOVE: readonly [page: RegExp, above: RegExp][] = [
  [/^\/cats\/[^/]+$/, /^\/$|^\/my\/cats\/[^/]+$|^\/threads\/[^/]+$/],
  [/^\/my\/cats\/all$/, /^\/admin$/],
  [CAT, /^\/my\/cats(\/all|\/archive)?$|^\/admin\/history$/],
  [/^\/admin\/people\/[^/]+$/, /^\/admin\/(team|adopters|history)$/],
];

/**
 * Whether the page before is one that this page belongs to. Then going back there also keeps
 * its filters and scroll position. The account page, say, is not: nobody looks for it there.
 */
export function cameFromAbove(path: string, parent: string): boolean {
  const before = trail[at - 1]?.path;
  if (before === undefined) return false;
  return (
    before === parent || ALSO_ABOVE.some(([page, above]) => page.test(path) && above.test(before))
  );
}
