import { expect, test } from "vitest";
import { setLanguage } from "../i18n";
import { ageOf, formatDate } from "./format";

const today = new Date(2026, 11, 11); // 11 December 2026

test.each([
  ["2026-12-01", "month", { unit: "newborn", count: 0 }],
  ["2026-11-01", "month", { unit: "months", count: 1 }],
  ["2026-11-20", "day", { unit: "weeks", count: 3 }],
  ["2026-12-08", "day", { unit: "newborn", count: 0 }],
  ["2026-03-01", "month", { unit: "months", count: 9 }],
  ["2025-12-12", "day", { unit: "months", count: 11 }],
  ["2025-01-01", "month", { unit: "months", count: 23 }],
  ["2024-12-01", "month", { unit: "years", count: 2 }],
] as const)("born %s (%s)", (born, precision, expected) => {
  expect(ageOf(born, precision, today)).toEqual(expected);
});

test("dates read naturally in both languages and don't shift by a day", () => {
  expect(formatDate("2027-03-07")).toBe("7. März 2027");
  setLanguage("en");
  expect(formatDate("2027-03-07")).toBe("7 March 2027");
});
