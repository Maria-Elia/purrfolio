import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { currentLanguage, setLanguage, type Lang } from "../i18n";
import type { Filters } from "../lib/filters";
import { client, statusOf, unwrap, type Me, type ThreadDetail } from "./client";

const PAGE_SIZE = 24;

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
          params: { query: { ...filters, limit: PAGE_SIZE, offset: pageParam } },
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

export function useThreads() {
  return useQuery({
    queryKey: ["threads"],
    queryFn: () => unwrap(client.GET("/api/threads")),
  });
}

export function useThread(id: string) {
  return useQuery({
    queryKey: ["thread", id],
    queryFn: () =>
      unwrap(client.GET("/api/threads/{thread_id}", { params: { path: { thread_id: id } } })),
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
