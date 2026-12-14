import { useCallback, useEffect, useRef, useState } from "react";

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
 * (`leaveGuarded`). Reloading or closing the tab gets the browser's own warning.
 *
 * `leave` goes back for real; `stay` keeps the page; `release` lets go before the page
 * moves on by itself (after saving), so no extra entry stays behind.
 */
export function useLeaveGuard(active: boolean, goBack: () => void) {
  const [asking, setAsking] = useState(false);
  const [released, setReleased] = useState(false);
  const releasing = useRef(false);
  const gone = useRef(false); // left or released: nothing more to guard
  const on = active && !released;

  useEffect(() => {
    if (!on) return;
    guarded = true;
    pushMark();
    const onPop = () => {
      if (!releasing.current && !markOnTop()) setAsking(true);
    };
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("popstate", onPop);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      guarded = false;
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [on]);

  // Also called when the sheet closes after `leave`, so it checks that the page still stays.
  const stay = useCallback(() => {
    setAsking(false);
    if (!gone.current) pushMark();
  }, []);

  const leave = useCallback(() => {
    gone.current = true;
    setAsking(false);
    setReleased(true);
    guarded = false;
    goBack();
  }, [goBack]);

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

  return { asking, stay, leave, release };
}
