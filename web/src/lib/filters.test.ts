import { expect, test } from "vitest";
import { parseFilters, toParams } from "./filters";

test("filters survive the way into the address bar and back", () => {
  const filters = { sex: "female", region: "Chania", good_with_dogs: true } as const;
  expect(parseFilters(toParams(filters))).toEqual(filters);
});

test("unknown values are ignored", () => {
  expect(parseFilters(new URLSearchParams("sex=dog&status=adopted&good_with_kids=1&x=y"))).toEqual(
    {},
  );
});
