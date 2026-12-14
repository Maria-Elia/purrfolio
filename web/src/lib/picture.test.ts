import { expect, test } from "vitest";
import { outsidePicture } from "./picture";

function image(natural: [number, number], box: [number, number]): HTMLImageElement {
  const element = document.createElement("img");
  Object.defineProperty(element, "naturalWidth", { value: natural[0] });
  Object.defineProperty(element, "naturalHeight", { value: natural[1] });
  element.getBoundingClientRect = () => new DOMRect(0, 0, box[0], box[1]);
  return element;
}

test("a portrait photo on a wide screen leaves bands left and right", () => {
  // 1200 x 1600 in 1000 x 800: drawn 600 x 800, from x 200 to 800.
  const photo = image([1200, 1600], [1000, 800]);
  expect(outsidePicture(photo, 100, 400)).toBe(true);
  expect(outsidePicture(photo, 900, 400)).toBe(true);
  expect(outsidePicture(photo, 500, 400)).toBe(false);
  expect(outsidePicture(photo, 210, 10)).toBe(false);
});

test("a landscape photo on a phone leaves bands above and below", () => {
  // 1600 x 1200 in 375 x 700: drawn 375 x 281.25, from y 209.4 to 490.6.
  const photo = image([1600, 1200], [375, 700]);
  expect(outsidePicture(photo, 180, 100)).toBe(true);
  expect(outsidePicture(photo, 180, 600)).toBe(true);
  expect(outsidePicture(photo, 180, 350)).toBe(false);
});

test("before the photo has loaded nothing counts as beside it", () => {
  expect(outsidePicture(image([0, 0], [375, 700]), 10, 10)).toBe(false);
});
