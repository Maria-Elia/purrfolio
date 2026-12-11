import { expect, test } from "vitest";
import { outcomeOf } from "./send";

test.each([
  [0, "PATCH", "later"],
  [0, "POST", "later"],
  [502, "PATCH", "later"],
  [423, "HEAD", "later"],
  [409, "PATCH", "later"],
  [401, "POST", "pause"],
  [429, "POST", "pause"],
  [404, "PATCH", "lost"],
  [410, "HEAD", "lost"],
  [404, "POST", { failed: "gone" }],
  [409, "POST", { failed: "tooMany" }],
  [413, "POST", { failed: "tooBig" }],
  [415, "POST", { failed: "type" }],
  [403, "POST", { failed: "unknown" }],
] as const)("%i on %s", (status, method, expected) => {
  expect(outcomeOf(status, method)).toEqual(expected);
});
