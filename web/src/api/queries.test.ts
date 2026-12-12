import { expect, test } from "vitest";
import { MY_CAT } from "../test/data";
import { waitsForServer } from "./queries";

const withPhoto = (status: (typeof MY_CAT.media)[number]["status"]) => ({
  media: [{ ...MY_CAT.media[0]!, status }],
});

test("a cat is looked at again while the server isn't done with a file", () => {
  expect(waitsForServer(withPhoto("processing"))).toBe(true);
  // Right after an upload: tusd answered the phone, but the API doesn't know yet.
  expect(waitsForServer(withPhoto("uploading"))).toBe(true);
  expect(waitsForServer(withPhoto("ready"))).toBe(false);
  expect(waitsForServer(withPhoto("failed"))).toBe(false);
  expect(waitsForServer(undefined)).toBe(false);
});
