import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { currentLanguage, setLanguage, type Lang } from "../i18n";
import type { Filters } from "../lib/filters";
import {
  client,
  statusOf,
  unwrap,
  type CatWrite,
  type Me,
  type StaffCat,
  type ThreadDetail,
} from "./client";

const PAGE_SIZE = 24;

const SHUFFLE_KEY = "purrfolio.shuffle";

/**
 * The gallery is mixed anew for every visit, so that each cat is the large one at times. Within
 * a visit (this tab, also after reloading) the order stays, so the cat from before is still in
 * its place. Without session storage every load is mixed anew.
 */
export function visitShuffle(storage: Storage | undefined = globalThis.sessionStorage): number {
  try {
    const kept = Number(storage?.getItem(SHUFFLE_KEY));
    if (Number.isInteger(kept) && kept > 0) return kept;
    const fresh = 1 + Math.floor(Math.random() * (2 ** 31 - 2));
    storage?.setItem(SHUFFLE_KEY, String(fresh));
    return fresh;
  } catch {
    return 1 + Math.floor(Math.random() * (2 ** 31 - 2));
  }
}

export function usePublicSettings() {
  return useQuery({
    queryKey: ["settings"],
    queryFn: () => unwrap(client.GET("/api/settings/public")),
    staleTime: Infinity,
  });
}

const meQuery = {
  queryKey: ["me"],
  queryFn: async (): Promise<Me | null> => {
    try {
      return await unwrap(client.GET("/api/me"));
    } catch (error) {
      if (statusOf(error) === 401) return null;
      throw error;
    }
  },
};

/** The logged-in user, or null. */
export function useMe() {
  return useQuery({ ...meQuery, staleTime: 5 * 60_000 });
}

export function useGallery(filters: Filters) {
  return useInfiniteQuery({
    queryKey: ["gallery", filters],
    queryFn: ({ pageParam }) =>
      unwrap(
        client.GET("/api/gallery", {
          params: {
            query: { ...filters, shuffle: visitShuffle(), limit: PAGE_SIZE, offset: pageParam },
          },
        }),
      ),
    initialPageParam: 0,
    getNextPageParam: (last, pages) =>
      last.length === PAGE_SIZE ? pages.length * PAGE_SIZE : undefined,
    placeholderData: keepPreviousData,
  });
}

export function useCat(id: string) {
  return useQuery({
    queryKey: ["cat", id],
    queryFn: () =>
      unwrap(client.GET("/api/gallery/{cat_id}", { params: { path: { cat_id: id } } })),
  });
}

export function useThreads(enabled = true) {
  return useQuery({
    queryKey: ["threads"],
    queryFn: () => unwrap(client.GET("/api/threads")),
    enabled,
  });
}

export function useThread(id: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ["thread", id],
    queryFn: async () => {
      const thread = await unwrap(
        client.GET("/api/threads/{thread_id}", { params: { path: { thread_id: id } } }),
      );
      // Opening the thread marked it read: the list and the count in the bar change.
      void queryClient.invalidateQueries({ queryKey: ["threads"] });
      return thread;
    },
  });
}

export function useRequestCode() {
  return useMutation({
    mutationFn: (email: string) =>
      unwrap(
        client.POST("/api/auth/request-code", { body: { email, language: currentLanguage() } }),
      ),
  });
}

/** Logs in and resolves to the user. */
export function useVerifyCode() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { email: string; code: string }): Promise<Me> => {
      await unwrap(
        client.POST("/api/auth/verify-code", { body: { ...input, language: currentLanguage() } }),
      );
      const me = await queryClient.fetchQuery({ ...meQuery, staleTime: 0 });
      if (me === null) throw new Error("Logged in, but the session is missing");
      setLanguage(me.language === "en" ? "en" : "de");
      return me;
    },
  });
}

export function useLogout() {
  return useMutation({ mutationFn: () => unwrap(client.POST("/api/auth/logout")) });
}

export interface Profile {
  name?: string;
  language?: Lang;
  notify_mode?: Me["notify_mode"];
}

export function useUpdateMe() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (profile: Profile) => unwrap(client.PATCH("/api/me", { body: profile })),
    onSuccess: (me) => queryClient.setQueryData(["me"], me),
  });
}

export function useDeleteMe() {
  return useMutation({ mutationFn: () => unwrap(client.DELETE("/api/me")) });
}

function useStoreThread() {
  const queryClient = useQueryClient();
  return (thread: ThreadDetail) => {
    queryClient.setQueryData(["thread", thread.id], thread);
    void queryClient.invalidateQueries({ queryKey: ["threads"] });
  };
}

export function useAsk(catId: string) {
  return useMutation({
    mutationFn: (body: string) =>
      unwrap(
        client.POST("/api/cats/{cat_id}/questions", {
          params: { path: { cat_id: catId } },
          body: { body },
        }),
      ),
    onSuccess: useStoreThread(),
  });
}

export function useReply(threadId: string) {
  return useMutation({
    mutationFn: (body: string) =>
      unwrap(
        client.POST("/api/threads/{thread_id}/messages", {
          params: { path: { thread_id: threadId } },
          body: { body },
        }),
      ),
    onSuccess: useStoreThread(),
  });
}

// Rescuers and admins

export type CatList = "mine" | "all" | "archive";

/** May look after cats at all. */
export function isKeeper(me: Me): boolean {
  return me.role !== "adopter";
}

/** Runs the app: admins and the operator. */
export function isStaff(me: Me): boolean {
  return me.role === "admin" || me.role === "operator";
}

/** May change this cat. The API has the last word. */
export function mayEdit(me: Me, cat: StaffCat): boolean {
  if (cat.archived_at !== null) return false;
  return isStaff(me) || cat.rescuer_id === me.id;
}

export function useStaffCats(list: CatList, enabled = true) {
  return useQuery({
    enabled,
    queryKey: ["staff-cats", list],
    queryFn: () =>
      unwrap(
        client.GET("/api/cats", {
          params: { query: { mine: list === "mine", archived: list === "archive", limit: 500 } },
        }),
      ),
  });
}

/** The server still works on a photo or video, or hasn't heard yet that its upload is
 * complete: tusd answers the phone before it tells the API, so right after an upload the
 * file can still be "uploading". */
export function waitsForServer(cat: Pick<StaffCat, "media"> | undefined): boolean {
  return !!cat?.media.some((m) => m.status === "processing" || m.status === "uploading");
}

export function useStaffCat(id: string) {
  return useQuery({
    queryKey: ["staff-cat", id],
    queryFn: () => unwrap(client.GET("/api/cats/{cat_id}", { params: { path: { cat_id: id } } })),
    refetchInterval: ({ state }) => (waitsForServer(state.data) ? 5000 : false),
  });
}

export function addVaccination(id: string, body: { vaccine: string; given_on: string }) {
  return unwrap(
    client.POST("/api/cats/{cat_id}/vaccinations", { params: { path: { cat_id: id } }, body }),
  );
}

/** After a change to a cat: everything that shows it is out of date. */
export function useRefreshCat() {
  const queryClient = useQueryClient();
  // Not awaited: a saved answer counts as saved, even if loading the rest takes a while.
  return (id: string, cat?: StaffCat) => {
    if (cat) queryClient.setQueryData(["staff-cat", id], cat);
    const outdated = [["staff-cats"], ["cat", id], ["gallery"]];
    for (const queryKey of cat ? outdated : [...outdated, ["staff-cat", id]]) {
      void queryClient.invalidateQueries({ queryKey });
    }
  };
}

export function useCreateCat() {
  const refresh = useRefreshCat();
  return useMutation({
    mutationFn: (cat: CatWrite) =>
      unwrap(client.POST("/api/cats", { body: cat as Required<CatWrite> })),
    onSuccess: (cat) => refresh(cat.id, cat),
  });
}

export function useSaveCat(id: string) {
  const refresh = useRefreshCat();
  return useMutation({
    mutationFn: (cat: CatWrite) =>
      unwrap(
        client.PATCH("/api/cats/{cat_id}", {
          params: { path: { cat_id: id } },
          body: cat as Required<CatWrite>,
        }),
      ),
    onSuccess: (cat) => refresh(id, cat),
  });
}

export function useAddVaccination(id: string) {
  const refresh = useRefreshCat();
  return useMutation({
    mutationFn: (body: { vaccine: string; given_on: string }) => addVaccination(id, body),
    onSuccess: () => refresh(id),
  });
}

export function useRemoveVaccination(id: string) {
  const refresh = useRefreshCat();
  return useMutation({
    mutationFn: (vaccinationId: string) =>
      unwrap(
        client.DELETE("/api/cats/{cat_id}/vaccinations/{vaccination_id}", {
          params: { path: { cat_id: id, vaccination_id: vaccinationId } },
        }),
      ),
    onSuccess: () => refresh(id),
  });
}

export function useDeleteMedia(id: string) {
  const refresh = useRefreshCat();
  return useMutation({
    mutationFn: (mediaId: string) =>
      unwrap(
        client.DELETE("/api/cats/{cat_id}/media/{media_id}", {
          params: { path: { cat_id: id, media_id: mediaId } },
        }),
      ),
    onSuccess: () => refresh(id),
  });
}

/** The API wants the ids of all photos and videos, in their new order. */
export function useOrderMedia(id: string) {
  const refresh = useRefreshCat();
  return useMutation({
    mutationFn: (mediaIds: string[]) =>
      unwrap(
        client.PUT("/api/cats/{cat_id}/media/order", {
          params: { path: { cat_id: id } },
          body: { media_ids: mediaIds },
        }),
      ),
    onSuccess: () => refresh(id),
  });
}

export type Farewell =
  | { what: "adopted"; happened_on: string; details: string | null }
  | { what: "deceased"; happened_on: string }
  | { what: "mistake" };

/** Takes a cat out of the gallery for good: into the archive, or deleted if it was a mistake. */
export function useFarewell(id: string) {
  const refresh = useRefreshCat();
  const params = { path: { cat_id: id } };
  return useMutation({
    mutationFn: async (farewell: Farewell): Promise<void> => {
      if (farewell.what === "mistake") {
        await unwrap(client.DELETE("/api/cats/{cat_id}", { params }));
      } else if (farewell.what === "adopted") {
        const { happened_on, details } = farewell;
        await unwrap(
          client.POST("/api/cats/{cat_id}/adopt", { params, body: { happened_on, details } }),
        );
      } else {
        const { happened_on } = farewell;
        await unwrap(client.POST("/api/cats/{cat_id}/deceased", { params, body: { happened_on } }));
      }
    },
    onSuccess: () => refresh(id),
  });
}
