import { expect, test } from "vitest";
import { checkVideo, fit, prepare } from "./prepare";

const LIMITS = { seconds: 30, mb: 1 };
const video = (size = 10, type = "video/mp4") => new Blob([new Uint8Array(size)], { type });

test.each([
  [4096, 3072, [2048, 1536]],
  [1000, 4000, [512, 2048]],
  [800, 600, [800, 600]],
])("%i x %i fits into %o", (width, height, expected) => {
  expect(fit(width, height)).toEqual(expected);
});

test.each([
  [30.9, null],
  [31.5, "long"],
  [Infinity, null],
])("a video of %f seconds", async (seconds, expected) => {
  expect(await checkVideo(video(), LIMITS, () => Promise.resolve(seconds))).toBe(expected);
});

test("other reasons to refuse a video", async () => {
  const unknown = () => Promise.reject(new Error("no idea"));
  expect(await checkVideo(video(2 * 1024 * 1024), LIMITS, unknown)).toBe("big");
  expect(await checkVideo(video(10, "video/x-msvideo"), LIMITS, unknown)).toBe("video");
  expect(await checkVideo(video(), LIMITS, unknown)).toBeNull();
});

test("a file that isn't a photo is refused", async () => {
  const file = new File(["hello"], "cat.heic", { type: "image/heic" });
  expect(await prepare(file, LIMITS)).toEqual({ refusal: "photo" });
});
