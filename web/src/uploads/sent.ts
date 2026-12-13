import { useSyncExternalStore } from "react";

/**
 * Files this tab has finished sending. The server still has to make its own pictures from them,
 * and until it has, the cat page keeps showing the phone's copy in their place. Kept in memory
 * only: after a reload the page shows what the server has.
 */
export interface Sent {
  /** The upload's id in the queue. */
  id: string;
  catId: string;
  /** Matches the media's upload_ref. */
  ref: string;
  file: Blob;
  type: string;
  sentAt: number;
}

let items: readonly Sent[] = [];
const listeners = new Set<() => void>();

function set(next: readonly Sent[]) {
  items = next;
  listeners.forEach((listener) => listener());
}

export function addSent(item: Sent): void {
  set([...items.filter((other) => other.id !== item.id), item]);
}

export function removeSent(id: string): void {
  if (items.some((item) => item.id === id)) set(items.filter((item) => item.id !== id));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** All of them; filter by cat where you use them, so the list stays the same object. */
export function useSent(): readonly Sent[] {
  return useSyncExternalStore(subscribe, () => items);
}

/**
 * The server's upload_ref for an upload at tusd's `url`: the first 16 hex characters of the
 * SHA-256 of the upload id, the address's last part.
 */
export async function refOf(url: string): Promise<string> {
  const id = new URL(url, window.location.href).pathname.split("/").filter(Boolean).pop() ?? "";
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id));
  return [...new Uint8Array(hash)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 16);
}
