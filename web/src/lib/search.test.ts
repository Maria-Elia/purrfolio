import { expect, test } from "vitest";
import { matches } from "./search";

test.each([
  ["", true],
  ["lun", true],
  ["LUNA", true],
  ["muller", true],
  ["müller luna", true],
  ["  luna ", true],
  ["maya", false],
  ["luna maya", false],
])("%j finds Luna by Anna Müller: %s", (search, found) => {
  expect(matches(search, "Luna", null, "Anna Müller")).toBe(found);
});
