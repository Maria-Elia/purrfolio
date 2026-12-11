import { expect, test } from "vitest";
import { safeNext } from "./nextPath";

test.each([
  ["/threads/1", "/threads/1"],
  ["/cats/1?x=y", "/cats/1?x=y"],
  [null, "/"],
  ["", "/"],
  ["threads", "/"],
  ["//evil.example", "/"],
  ["/\\evil.example", "/"],
  ["/\t/evil.example", "/"],
  ["https://evil.example", "/"],
  ["javascript:alert(1)", "/"],
])("%j leads to %s", (raw, expected) => {
  expect(safeNext(raw)).toBe(expected);
});
