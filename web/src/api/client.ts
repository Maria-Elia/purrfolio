import { QueryCache, QueryClient } from "@tanstack/react-query";
import createClient from "openapi-fetch";
import type { components, paths } from "./schema";

type Schemas = components["schemas"];
export type Cat = Schemas["GalleryCatOut"];
/** A cat as rescuers and admins see it. */
export type StaffCat = Schemas["CatOut"];
export type Media = Schemas["MediaOut"];
export type Drawing = Schemas["Drawing"];
export type CatWrite = Partial<Schemas["CatWrite"]>;
export type Me = Schemas["MeOut"];
/** Somebody with an account, as admins see them. */
export type Person = Schemas["UserAdminOut"];
export type Setting = Schemas["SettingOut"];
export type AuditEntry = Schemas["AuditOut"];
export type Thread = Schemas["ThreadOut"];
export type ThreadDetail = Schemas["ThreadDetailOut"];
export type PublicSettings = Schemas["PublicSettingsOut"];

/** The API answered, but not with success. Network failures stay TypeErrors. */
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`API answered ${status}`);
    this.status = status;
  }
}

const GET_TIMEOUT = 15_000;

export const client = createClient<paths>({
  baseUrl: window.location.origin,
  fetch: (request) =>
    // Nobody waits forever. Saving may take longer: giving up could save something twice.
    globalThis.fetch(
      request,
      request.method === "GET" ? { signal: AbortSignal.timeout(GET_TIMEOUT) } : undefined,
    ),
});

/** The data of a successful call. Throws ApiError otherwise. */
export async function unwrap<T>(call: Promise<{ data?: T; response: Response }>): Promise<T> {
  const { data, response } = await call;
  if (!response.ok) throw new ApiError(response.status);
  return data as T;
}

export function statusOf(error: unknown): number | null {
  return error instanceof ApiError ? error.status : null;
}

function isTimeout(error: unknown): boolean {
  return error instanceof DOMException && error.name === "TimeoutError";
}

export function makeQueryClient({ retry = true } = {}): QueryClient {
  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error) => {
        // The session ended: find out, so that pages ask for a new login.
        if (statusOf(error) === 401) void queryClient.invalidateQueries({ queryKey: ["me"] });
      },
    }),
    defaultOptions: {
      // Without a connection: fail and say so, instead of waiting silently.
      mutations: { networkMode: "always" },
      queries: {
        networkMode: "always",
        refetchOnReconnect: true,
        staleTime: 30_000,
        // An answer from the API won't change by asking again. A lost connection may.
        retry: (count, error) =>
          retry && statusOf(error) === null && !isTimeout(error) && count < 2,
      },
    },
  });
  return queryClient;
}
