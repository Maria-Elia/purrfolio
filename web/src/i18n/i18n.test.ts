import { expect, test } from "vitest";
import de from "./de.json";
import en from "./en.json";
import { detectLanguage } from ".";

function keys(node: object, prefix = ""): string[] {
  return Object.entries(node).flatMap(([key, value]) =>
    typeof value === "string" ? [prefix + key] : keys(value as object, `${prefix}${key}.`),
  );
}

test("German and English have the same keys", () => {
  expect(keys(de).sort()).toEqual(keys(en).sort());
});

test("no text is empty or contains an em dash", () => {
  for (const text of [JSON.stringify(de), JSON.stringify(en)]) {
    expect(text).not.toContain('""');
    expect(text).not.toContain("\u2014");
  }
});

test.each([
  [null, "de-AT", "de"],
  [null, "en-GB", "en"],
  [null, "el", "en"],
  ["de", "en-GB", "de"],
  ["fr", "de", "de"],
])("stored %s and browser %s give %s", (stored, browser, expected) => {
  expect(detectLanguage(stored, browser)).toBe(expected);
});
