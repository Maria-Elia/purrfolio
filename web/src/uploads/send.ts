import { DetailedError, Upload as TusUpload } from "tus-js-client";
import type { Upload, UploadError } from "./store";

const CHUNK = 5 * 1024 * 1024;

export type Outcome =
  | "done"
  | "cancelled"
  /** No connection, or the server has a problem: try again soon. */
  | "later"
  /** Not logged in, or too many uploads this hour: trying again soon won't help. */
  | "pause"
  /** tusd no longer has the part that was sent already. */
  | "lost"
  | { failed: UploadError };

/** What the server's answer means for the upload. No answer is status 0. */
export function outcomeOf(status: number, method: string): Outcome {
  if (status === 0 || status >= 500 || status === 423) return "later";
  if (status === 401 || status === 429) return "pause";
  if (status === 413) return { failed: "tooBig" };
  if (status === 415) return { failed: "type" };
  if (method === "POST") {
    // Our own API decides whether an upload may start (media/hooks.py).
    if (status === 409) return { failed: "tooMany" };
    if (status === 404) return { failed: "gone" };
  } else {
    if (status === 409) return "later"; // tusd has more or less of it than we thought
    if (status === 404 || status === 410) return "lost";
  }
  return { failed: "unknown" };
}

function outcomeOfError(error: Error): Outcome {
  if (!(error instanceof DetailedError)) return { failed: "unknown" };
  return outcomeOf(
    error.originalResponse?.getStatus() ?? 0,
    error.originalRequest?.getMethod() ?? "",
  );
}

/** Sends one file, from where it stopped last time. */
export function send(
  item: Upload,
  on: { progress: (percent: number) => void; url: (url: string) => void },
): { outcome: Promise<Outcome>; cancel: () => void } {
  let cancel = () => {};
  const outcome = new Promise<Outcome>((resolve) => {
    const upload = new TusUpload(item.file, {
      endpoint: "/uploads/",
      uploadUrl: item.url ?? null,
      chunkSize: CHUNK,
      retryDelays: [0, 1000, 3000],
      storeFingerprintForResuming: false, // the queue remembers the address itself
      metadata: { cat_id: item.catId, filetype: item.type },
      onShouldRetry: (error) => navigator.onLine && outcomeOfError(error) === "later",
      onUploadUrlAvailable: () => {
        if (upload.url) on.url(upload.url);
      },
      onProgress: (sent, total) => on.progress(total ? Math.floor((100 * sent) / total) : 0),
      onSuccess: () => resolve("done"),
      onError: (error) => resolve(outcomeOfError(error)),
    });
    cancel = () => {
      upload.abort(true).catch(() => {}); // what's left on the server is cleaned up at night
      resolve("cancelled");
    };
    upload.start();
  });
  return { outcome, cancel: () => cancel() };
}

/** Deletes what tusd has of an upload. */
export function discard(url: string): Promise<void> {
  return TusUpload.terminate(url).catch(() => {});
}
