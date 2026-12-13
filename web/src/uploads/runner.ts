import { discard, send } from "./send";
import { addSent, refOf } from "./sent";
import * as store from "./store";

const RETRY_MS = 30_000;

const progress = new Map<string, number>();
const listeners = new Set<() => void>();
let current: { id: string; cancel: () => void } | null = null;
let wake = () => {};

/** Percent sent of the upload that is under way in this tab. */
export function progressOf(id: string): number | null {
  return progress.get(id) ?? null;
}

export function onProgress(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function setProgress(id: string, percent: number | null) {
  if (progressOf(id) === percent) return;
  if (percent === null) progress.delete(id);
  else progress.set(id, percent);
  listeners.forEach((listener) => listener());
}

interface Callbacks {
  /** A file of this cat has arrived. */
  onDone: (catId: string) => void;
  /** The server wants a new login, or a break. */
  onPause: () => void;
}

/** Sends one file after another until none is left or the server can't be reached. */
async function drain(
  userId: string,
  signal: AbortSignal,
  callbacks: Callbacks,
): Promise<"empty" | "later" | "pause"> {
  const restarted = new Set<string>();
  while (!signal.aborted) {
    const item = (await store.list(userId)).find((upload) => upload.state === "waiting");
    if (!item || signal.aborted) return "empty";
    if (!navigator.onLine) return "later";

    let url = item.url;
    const sending = send(item, {
      progress: (percent) => setProgress(item.id, percent),
      url: (address) => {
        url = address;
        void store.patch(item.id, { url: address });
      },
    });
    current = { id: item.id, cancel: sending.cancel };
    const outcome = await sending.outcome;
    current = null;
    setProgress(item.id, null);

    if (outcome === "done") {
      // The phone's copy stands in until the server's pictures are ready.
      const ref = url ? await refOf(url).catch(() => null) : null;
      if (ref) {
        addSent({
          id: item.id,
          catId: item.catId,
          ref,
          file: item.file,
          type: item.type,
          sentAt: Date.now(),
        });
      }
      await store.remove(item.id);
      callbacks.onDone(item.catId);
    } else if (outcome === "lost") {
      const again = !restarted.has(item.id);
      restarted.add(item.id);
      await store.patch(
        item.id,
        again ? { url: undefined } : { state: "failed", error: "unknown", url: undefined },
      );
    } else if (outcome === "later" || outcome === "pause") {
      if (outcome === "pause") callbacks.onPause();
      return outcome;
    } else if (outcome !== "cancelled") {
      await store.patch(item.id, { state: "failed", error: outcome.failed });
    }
  }
  return "empty";
}

/** Works through this person's uploads while the app is open. Returns a function that stops it. */
export function startRunner(userId: string, callbacks: Callbacks): () => void {
  const stopped = new AbortController();
  const { signal } = stopped;

  async function run() {
    while (!signal.aborted) {
      let woken = false;
      let notify = () => {};
      wake = () => {
        woken = true;
        notify();
      };
      const result = await drain(userId, signal, callbacks).catch(() => "later" as const);
      if (signal.aborted) return;
      // Wait for a reason to go on. Something may have happened already.
      await new Promise<void>((resolve) => {
        notify = resolve;
        if (woken && result === "empty") resolve();
        if (result === "later") setTimeout(resolve, RETRY_MS);
      });
    }
  }

  // A change: maybe there is a new file, or the one under way was cancelled (in any tab).
  const unsubscribe = store.onChange(() => {
    if (current) {
      const { id, cancel } = current;
      void store.get(id).then((item) => {
        if (!item && current?.id === id) cancel();
      });
    } else wake();
  });
  const onVisible = () => {
    if (document.visibilityState === "visible") wake();
  };
  const onOnline = () => wake();
  window.addEventListener("online", onOnline);
  document.addEventListener("visibilitychange", onVisible);

  // Only one tab sends at a time. The others wait for their turn.
  const locks = (navigator as { locks?: LockManager }).locks;
  if (locks) locks.request("purrfolio-uploads", { signal }, run).catch(() => {});
  else void run();

  return () => {
    stopped.abort();
    unsubscribe();
    window.removeEventListener("online", onOnline);
    document.removeEventListener("visibilitychange", onVisible);
    wake();
  };
}

export async function cancel(id: string): Promise<void> {
  const item = await store.get(id);
  await store.remove(id);
  if (item?.url && current?.id !== id) await discard(item.url);
}

export function retry(id: string): Promise<void> {
  return store.patch(id, { state: "waiting", error: undefined });
}

/** Takes this person's files off the phone: all of them, or only those of one cat. */
export async function cancelAll(userId: string, catId?: string): Promise<void> {
  const items = await store.list(userId);
  const unwanted = catId ? items.filter((item) => item.catId === catId) : items;
  await Promise.all(unwanted.map((item) => cancel(item.id)));
}
