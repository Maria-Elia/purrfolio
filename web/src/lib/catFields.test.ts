import { readFileSync } from "node:fs";
import i18n from "i18next";
import { expect, test } from "vitest";
import { MY_CAT } from "../test/data";
import { ageText, formatDate, vaccineName } from "./format";
import { FACTS } from "./catLines";
import { answerText, changesOf, FIELDS, optionText, type FieldKey } from "./catFields";

const field = (key: FieldKey) => FIELDS.find((f) => f.key === key)!;

function changes(key: FieldKey, entries: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(entries)) form.set(name, value);
  return changesOf(field(key), form);
}

test("there is a question for every fact the API counts", () => {
  const rules = readFileSync("../api/src/purrfolio/cats/rules.py", "utf-8");
  const tracked = /TRACKED_FIELDS[^(]*\(([^)]*)\)/.exec(rules)![1]!.match(/\w+/g)!;
  expect(tracked).toHaveLength(FACTS);
  expect(FIELDS.filter((f) => !f.extra).map((f) => f.key)).toEqual(
    expect.arrayContaining(tracked.filter((key) => key !== "photo")),
  );
});

test("every option and question has words", () => {
  for (const { key, options = [] } of FIELDS) {
    expect(i18n.exists(`question.${key}`), key).toBe(true);
    expect(i18n.exists(`field.${key}`), key).toBe(true);
    for (const option of options) {
      expect(optionText(i18n.t, key, option)).not.toMatch(/^\w+\./);
    }
  }
});

test.each([
  ["name", { value: "  Luna " }, { name: "Luna" }],
  ["color", { value: "  " }, { color: null }],
  ["sex", { value: "unknown" }, { sex: "unknown" }],
  ["microchip", { value: "no" }, { microchip: false }],
  ["microchip", { value: "unknown" }, { microchip: null }],
  ["energy", { value: "4" }, { energy: 4 }],
  ["energy", { value: "unknown" }, { energy: null }],
  ["keep_hidden", { value: "yes" }, { keep_hidden: true }],
  [
    "fiv",
    { value: "negative", date: "2026-11-02" },
    { fiv: "negative", fiv_tested_at: "2026-11-02" },
  ],
  ["fiv", { value: "not_tested", date: "2026-11-02" }, { fiv: "not_tested", fiv_tested_at: null }],
  [
    "status",
    { value: "available_from", date: "2027-03-07" },
    { status: "available_from", available_from: "2027-03-07" },
  ],
  [
    "status",
    { value: "reserved", date: "2027-03-07" },
    { status: "reserved", available_from: null },
  ],
  [
    "birth_date",
    { how: "date", date: "2026-03-14" },
    { birth_date: "2026-03-14", birth_date_precision: "day" },
  ],
  [
    "birth_date",
    { how: "date", date: "2026-03-14", estimated: "on" },
    { birth_date: "2026-03-14", birth_date_precision: "month" },
  ],
  [
    "description",
    { value: "Lieb.", language: "de" },
    { description: "Lieb.", description_lang: "de" },
  ],
  ["description", { value: "", language: "de" }, { description: null, description_lang: null }],
  ["special_needs", { value: "Diät" }, { special_needs: "Diät" }],
] as const)("%s %o", (key, form, expected) => {
  expect(changes(key, form)).toEqual(expected);
});

test("an age becomes a date", () => {
  expect(changes("birth_date", { how: "age", count: "2", unit: "years" })).toMatchObject({
    birth_date_precision: "month",
  });
});

test("the birth date is answered with the age, and the day when it is known", () => {
  const age = ageText(i18n.t, MY_CAT);
  expect(answerText(i18n.t, MY_CAT, "birth_date")).toBe(age);
  const exact = { ...MY_CAT, birth_date_precision: "day" as const };
  expect(answerText(i18n.t, exact, "birth_date")).toBe(
    `${ageText(i18n.t, exact)} (${formatDate(exact.birth_date!)})`,
  );
});

test.each([
  ["fiv", "negativ, getestet am 2. November 2026"],
  ["felv", null],
  ["energy", "aktiv"],
  ["microchip", "ja"],
  ["eu_passport", null],
  ["status", "sofort zu haben"],
] as const)("answer to %s", (key, expected) => {
  expect(answerText(i18n.t, MY_CAT, key)).toBe(expected);
});

test("the usual vaccine names are translated, the rescue's own stay as written", () => {
  expect(vaccineName(i18n.t, "Rabies")).toBe("Tollwut");
  expect(vaccineName(i18n.t, "Other")).toBe("andere Impfung");
  expect(vaccineName(i18n.t, "Purevax 2.0")).toBe("Purevax 2.0");
});
