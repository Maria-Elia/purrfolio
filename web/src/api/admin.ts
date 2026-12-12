import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { client, unwrap, type Me, type Person } from "./client";
import { isStaff, useRefreshCat } from "./queries";

/** Everyone with an account: the team and the adopters. */
export function usePeople() {
  return useQuery({
    queryKey: ["people"],
    queryFn: () => unwrap(client.GET("/api/users")),
  });
}

/** May take this person's access and the like. The API has the last word. */
export function mayManage(me: Me, person: Person): boolean {
  if (!isStaff(me) || person.id === me.id || person.role === "operator") return false;
  return me.role === "operator" || person.role !== "admin";
}

/** A change to somebody. Waits for the new list, so that the page is right when a sheet closes. */
function usePersonChange<Input>(change: (input: Input) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["people"] }),
  });
}

export interface Invitation {
  email: string;
  name: string;
  role: "rescuer" | "admin";
  language: "de" | "en";
}

export function useInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: Invitation) => unwrap(client.POST("/api/users/invite", { body })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["people"] }),
  });
}

export function useSetAccess(id: string) {
  const params = { path: { user_id: id } };
  return usePersonChange((access: boolean) =>
    access
      ? unwrap(client.POST("/api/users/{user_id}/reactivate", { params }))
      : unwrap(client.POST("/api/users/{user_id}/deactivate", { params })),
  );
}

export function useSetRole(id: string) {
  const params = { path: { user_id: id } };
  return usePersonChange((role: "rescuer" | "admin") =>
    unwrap(client.PUT("/api/users/{user_id}/role", { params, body: { role } })),
  );
}

/** Gives all of somebody's cats to somebody else. */
export function useHandOver(id: string) {
  const queryClient = useQueryClient();
  const params = { path: { user_id: id } };
  return usePersonChange(async (rescuerId: string) => {
    const body = { rescuer_id: rescuerId };
    await unwrap(client.POST("/api/users/{user_id}/hand-over", { params, body }));
    void queryClient.invalidateQueries({ queryKey: ["staff-cats"] });
    void queryClient.invalidateQueries({ queryKey: ["staff-cat"] });
  });
}

/** Pins the day an adopter's account is deleted. null: automatic again. */
export function usePinExpiry(id: string) {
  const params = { path: { user_id: id } };
  return usePersonChange((day: string | null) =>
    unwrap(client.PUT("/api/users/{user_id}/expiry", { params, body: { expires_on: day } })),
  );
}

/** Review mode: shows a cat in the gallery, or takes that back. */
export function useApprove(catId: string) {
  const refresh = useRefreshCat();
  const params = { path: { cat_id: catId } };
  return useMutation({
    mutationFn: (approved: boolean) =>
      approved
        ? unwrap(client.POST("/api/cats/{cat_id}/publish", { params }))
        : unwrap(client.POST("/api/cats/{cat_id}/unpublish", { params })),
    onSuccess: (cat) => refresh(catId, cat),
  });
}

export function useReassign(catId: string) {
  const refresh = useRefreshCat();
  const queryClient = useQueryClient();
  const params = { path: { cat_id: catId } };
  return useMutation({
    mutationFn: (rescuerId: string) =>
      unwrap(
        client.POST("/api/cats/{cat_id}/reassign", { params, body: { rescuer_id: rescuerId } }),
      ),
    onSuccess: (cat) => {
      refresh(catId, cat);
      void queryClient.invalidateQueries({ queryKey: ["people"] }); // how many cats each has
    },
  });
}

/** Brings a cat back from the archive. */
export function useRestore(catId: string) {
  const refresh = useRefreshCat();
  const params = { path: { cat_id: catId } };
  return useMutation({
    mutationFn: () => unwrap(client.POST("/api/cats/{cat_id}/restore", { params })),
    onSuccess: (cat) => refresh(catId, cat),
  });
}

export interface HistoryFilter {
  entity?: string;
  entity_id?: string;
}

const HISTORY_PAGE = 50;

/** Who changed what, newest first. */
export function useHistory(filter: HistoryFilter) {
  return useInfiniteQuery({
    queryKey: ["history", filter],
    queryFn: ({ pageParam }) =>
      unwrap(
        client.GET("/api/audit-log", {
          params: { query: { limit: HISTORY_PAGE, ...filter, before: pageParam } },
        }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.length === HISTORY_PAGE ? last.at(-1)?.id : undefined),
    staleTime: 0, // whoever looks here wants to see what just happened
  });
}

export function useSettings() {
  return useQuery({
    queryKey: ["admin-settings"],
    queryFn: () => unwrap(client.GET("/api/settings")),
  });
}

export function useSaveSetting(key: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (value: string | number | boolean | null) =>
      unwrap(client.PUT("/api/settings/{key}", { params: { path: { key } }, body: { value } })),
    onSuccess: async () => {
      // "settings" is what everybody sees. The publish mode also decides which cats are public.
      for (const other of ["settings", "gallery", "staff-cats", "staff-cat", "cat"]) {
        void queryClient.invalidateQueries({ queryKey: [other] });
      }
      await queryClient.invalidateQueries({ queryKey: ["admin-settings"] });
    },
  });
}
