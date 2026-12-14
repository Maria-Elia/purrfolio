import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";

const MARK = "leaveGuard";
let guarded = false;

/** Whether a page holds unsaved input and asks before it is left. */
export function leaveGuarded(): boolean {
  return guarded;
}

function markOnTop(): boolean {
  return Boolean((window.history.state as Record<string, unknown> | null)?.[MARK]);
}

function pushMark() {
  if (!markOnTop()) window.history.pushState({ ...window.history.state, [MARK]: true }, "");
}

/**
 * While `active`, the way back asks first. An extra history entry catches the back gesture:
 * going back only removes it, and the page asks. The back arrow goes the same way
 * (`leaveGuarded`). A link to another page of the app asks too and goes there on `leave`.
 * Reloading or closing the tab gets the browser's own warning.
 *
 * `leave` goes back for real; `stay` keeps the page; `release` lets go before the page
 * moves on by itself (after saving), so no extra entry stays behind.
 */
export function useLeaveGuard(active: boolean, goBack: () => void) {
  const [asking, setAsking] = useState(false);
  const [released, setReleased] = useState(false);
  const releasing = useRef(false);
  const gone = useRef(false); // left or released: nothing more to guard
  const target = useRef<string | null>(null); // the link that was followed, if one was
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const here = pathname + search;
  const on = active && !released;

  useEffect(() => {
    if (!on) return;
    guarded = true;
    pushMark();
    const onPop = () => {
      if (!releasing.current && !markOnTop()) setAsking(true);
    };
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    // Before the router sees the click: a link inside the app waits for the answer.
    const onClick = (event: MouseEvent) => {
      const to = appLinkOf(event);
      if (to === null || to === here) return;
      event.preventDefault();
      event.stopPropagation();
      target.current = to;
      setAsking(true);
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      guarded = false;
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [on, here]);

  // Also called when the sheet closes after `leave`, so it checks that the page still stays.
  const stay = useCallback(() => {
    target.current = null;
    setAsking(false);
    if (!gone.current) pushMark();
  }, []);

  const release = useCallback(
    () =>
      new Promise<void>((resolve) => {
        gone.current = true;
        setReleased(true);
        guarded = false;
        if (!markOnTop()) return resolve();
        releasing.current = true;
        window.addEventListener("popstate", () => resolve(), { once: true });
        window.history.back();
      }),
    [],
  );

  const leave = useCallback(() => {
    const to = target.current;
    setAsking(false);
    if (to === null) {
      gone.current = true;
      setReleased(true);
      guarded = false;
      goBack();
    } else {
      void release().then(() => navigate(to));
    }
  }, [goBack, navigate, release]);

  return { asking, stay, leave, release };
}

/** Where a plain click on a link inside the app leads, or null for anything else. */
function appLinkOf(event: MouseEvent): string | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const link = (event.target as Element | null)?.closest?.("a[href]");
  if (!(link instanceof HTMLAnchorElement)) return null;
  if (link.target && link.target !== "_self") return null;
  if (link.hasAttribute("download")) return null;
  const url = new URL(link.href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  return url.pathname + url.search + url.hash;
}
