import { useState } from "react";
import type { PublicSettings, StaffCat } from "../api/client";
import { usePublicSettings } from "../api/queries";
import { prepare, type Refusal } from "./prepare";
import * as store from "./store";

/** A file that isn't uploaded, and why. */
export interface Refused {
  file: string;
  why: Refusal | "many" | "room";
}

/** How many more photos and videos this cat may have. */
export function roomFor(cat: StaffCat, waiting: store.Upload[], settings: PublicSettings) {
  const count = (kind: "photo" | "video") =>
    cat.media.filter((m) => m.kind === kind && m.status !== "failed").length +
    // One that has started is already among the cat's media.
    waiting.filter(
      (u) => !u.url && u.state === "waiting" && u.type.startsWith("video/") === (kind === "video"),
    ).length;
  return {
    photo: settings.max_photos_per_cat - count("photo"),
    video: settings.max_videos_per_cat - count("video"),
  };
}

/** Puts files in the queue. Resolves to those that can't be uploaded. */
export function useAddFiles(userId: string) {
  const { data: settings } = usePublicSettings();
  const [busy, setBusy] = useState(false);

  async function addFiles(cat: StaffCat, files: readonly File[]): Promise<Refused[]> {
    if (!settings) return [];
    setBusy(true);
    const limits = { seconds: settings.max_video_seconds, mb: settings.max_video_upload_mb };
    const refused: Refused[] = [];
    try {
      const waiting = (await store.list(userId)).filter((item) => item.catId === cat.id);
      const room = roomFor(cat, waiting, settings);
      for (const file of files) {
        const kind = file.type.startsWith("video/") ? "video" : "photo";
        if (room[kind] <= 0) {
          refused.push({ file: file.name, why: "many" });
          continue;
        }
        const ready = await prepare(file, limits);
        if ("refusal" in ready) {
          refused.push({ file: file.name, why: ready.refusal });
          continue;
        }
        await store.add({
          id: crypto.randomUUID(),
          userId,
          catId: cat.id,
          file: ready.blob,
          type: ready.blob.type,
          state: "waiting",
          addedAt: Date.now(),
        });
        room[kind] -= 1;
      }
    } catch {
      refused.push({ file: "", why: "room" });
    } finally {
      setBusy(false);
    }
    return refused;
  }

  return { addFiles, busy };
}
