import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { Me } from "../api/client";
import { isKeeper, useMe, useRefreshCat } from "../api/queries";
import { onProgress, progressOf, startRunner } from "./runner";
import * as store from "./store";

/** Uploads what is waiting, as long as someone who may upload is logged in. */
export function useRunner(): void {
  const { data: me } = useMe();
  const queryClient = useQueryClient();
  const refresh = useRefreshCat();
  const [callbacks] = useState({
    onDone: (catId: string) => void refresh(catId),
    onPause: () => void queryClient.invalidateQueries({ queryKey: ["me"] }),
  });
  const userId = me && isKeeper(me) ? me.id : null;
  useEffect(() => (userId ? startRunner(userId, callbacks) : undefined), [userId, callbacks]);
}

/** This person's uploads, oldest first. Keeps up with changes. */
export function useUploads(me: Me | null | undefined): store.Upload[] {
  const [uploads, setUploads] = useState<store.Upload[]>([]);
  const userId = me?.id;
  useEffect(() => {
    if (!userId) return;
    let current = true;
    const load = () =>
      void store
        .list(userId)
        .then((items) => current && setUploads(items))
        .catch(() => {}); // private windows may have no storage
    load();
    const unsubscribe = store.onChange(load);
    return () => {
      current = false;
      unsubscribe();
    };
  }, [userId]);
  return uploads;
}

export function useProgress(id: string): number | null {
  return useSyncExternalStore(onProgress, () => progressOf(id));
}
