import type { paths } from "../api/schema";

type Query = NonNullable<paths["/api/gallery"]["get"]["parameters"]["query"]>;
export type Filters = Omit<Query, "limit" | "offset">;

export const SEXES = ["female", "male"] as const;
export const STATUSES = ["available", "available_from", "reserved"] as const;
export const COMPANIONS = ["good_with_cats", "good_with_dogs", "good_with_kids"] as const;

function oneOf<T extends string>(options: readonly T[], value: string | null): T | undefined {
  return options.find((option) => option === value);
}

/** Filters from the address bar. Anything unknown is ignored. */
export function parseFilters(params: URLSearchParams): Filters {
  const filters: Filters = {};
  const sex = oneOf(SEXES, params.get("sex"));
  if (sex) filters.sex = sex;
  const status = oneOf(STATUSES, params.get("status"));
  if (status) filters.status = status;
  const region = params.get("region");
  if (region) filters.region = region;
  for (const key of COMPANIONS) if (params.get(key) === "true") filters[key] = true;
  return filters;
}

export function toParams(filters: Filters): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, String(value));
  }
  return params;
}
