import { openDB, type DBSchema, type IDBPDatabase } from "idb";

/** Why an upload can't go on. The rescuer has to decide what to do. */
export type UploadError = "tooMany" | "tooBig" | "type" | "gone" | "unknown";

/** A file on its way to the server. It stays on the phone until all of it has arrived. */
export interface Upload {
  id: string;
  /** Only runs while this person is logged in. */
  userId: string;
  catId: string;
  file: Blob;
  type: string;
  state: "waiting" | "failed";
  error?: UploadError;
  /** tusd's address, known once the upload has started. */
  url?: string;
  addedAt: number;
}

interface Schema extends DBSchema {
  uploads: { key: string; value: Upload; indexes: { userId: string } };
}

let opening: Promise<IDBPDatabase<Schema>> | null = null;

function db() {
  opening ??= openDB<Schema>("purrfolio", 1, {
    upgrade(database) {
      database.createObjectStore("uploads", { keyPath: "id" }).createIndex("userId", "userId");
    },
  }).catch((error: unknown) => {
    opening = null; // the next call tries again
    throw error;
  });
  return opening;
}

/** Other tabs hear about changes too. */
const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("uploads");
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
channel?.addEventListener("message", tell);

/** Calls back after every change to the queue. */
export function onChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function changed() {
  tell();
  channel?.postMessage(null);
}

/** Throws if the phone has no room for it. */
export async function add(item: Upload): Promise<void> {
  await (await db()).add("uploads", item);
  changed();
}

export async function get(id: string): Promise<Upload | undefined> {
  return (await db()).get("uploads", id);
}

/** Oldest first. */
export async function list(userId: string): Promise<Upload[]> {
  const items = await (await db()).getAllFromIndex("uploads", "userId", userId);
  return items.sort((a, b) => a.addedAt - b.addedAt);
}

/** Does nothing if the upload was cancelled in the meantime. */
export async function patch(id: string, change: Partial<Upload>): Promise<void> {
  const tx = (await db()).transaction("uploads", "readwrite");
  const item = await tx.store.get(id);
  if (item) await tx.store.put({ ...item, ...change });
  await tx.done;
  changed();
}

export async function remove(id: string): Promise<void> {
  await (await db()).delete("uploads", id);
  changed();
}
