import { expect, test } from "vitest";
import { setLanguage } from "../i18n";
import i18n from "../i18n";
import { ageOf, formatDate, formatWhen, waitedFor } from "./format";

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

test("list times get shorter the closer they are", () => {
  const now = new Date(2026, 11, 11, 18, 0);
  const t = i18n.t.bind(i18n);
  expect(formatWhen(new Date(2026, 11, 11, 9, 5).toISOString(), t, now)).toBe("09:05");
  expect(formatWhen(new Date(2026, 11, 10, 23, 0).toISOString(), t, now)).toBe("gestern");
  expect(formatWhen(new Date(2026, 11, 7, 12, 0).toISOString(), t, now)).toBe("Montag");
  expect(formatWhen(new Date(2026, 10, 3, 12, 0).toISOString(), t, now)).toBe("3. Nov.");
  expect(formatWhen(new Date(2025, 10, 3, 12, 0).toISOString(), t, now)).toBe("3.11.25");
});

test("waits read as minutes, hours, then days", () => {
  const now = new Date(2026, 11, 11, 18, 0);
  const t = i18n.t.bind(i18n);
  expect(waitedFor(new Date(2026, 11, 11, 17, 59).toISOString(), t, now)).toBe("seit 1 Minute");
  expect(waitedFor(new Date(2026, 11, 11, 13, 0).toISOString(), t, now)).toBe("seit 5 Stunden");
  expect(waitedFor(new Date(2026, 11, 10, 18, 0).toISOString(), t, now)).toBe("seit 24 Stunden");
  expect(waitedFor(new Date(2026, 11, 8, 18, 0).toISOString(), t, now)).toBe("seit 3 Tagen");
});
