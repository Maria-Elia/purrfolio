import { expect, test } from "vitest";
import { birthFromAge } from "./birth";

test.each([
  [8, "weeks", new Date(2026, 11, 11), "2026-10-16", "day"],
  [2, "months", new Date(2026, 11, 31), "2026-10-01", "month"],
  [1, "months", new Date(2026, 0, 15), "2025-12-01", "month"],
  [3, "years", new Date(2026, 11, 11), "2023-12-01", "month"],
] as const)("%i %s before %s", (count, unit, today, date, precision) => {
  expect(birthFromAge(count, unit, today)).toEqual({
    birth_date: date,
    birth_date_precision: precision,
  });
});
