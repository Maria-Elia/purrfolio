import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { CAT, MY_CAT, RESCUER } from "../test/data";
import { mockApi, renderApp } from "../test/utils";

test.each([
  ["/", "Start", "page"],
  [`/cats/${CAT.id}`, "Start", "true"],
  ["/my/cats", "Katzen", "page"],
  ["/my/cats/archive", "Katzen", "true"],
  ["/threads", "Fragen", "page"],
  ["/account", "Konto", "page"],
])("on %s, %s is marked", async (path, name, mark) => {
  mockApi({
    "GET /api/me": RESCUER,
    "GET /api/gallery": [CAT],
    [`GET /api/gallery/${CAT.id}`]: CAT,
    "GET /api/cats": [MY_CAT],
    "GET /api/threads": [],
  });
  renderApp(path);
  const bar = within(screen.getByRole("banner"));
  const link = await bar.findByRole("link", { name });
  expect(link).toHaveAttribute("aria-current", mark);
  const marked = bar.getAllByRole("link").filter((l) => l.hasAttribute("aria-current"));
  expect(marked).toEqual([link]);
});

test("visitors see the start page and the login", async () => {
  mockApi({ "GET /api/gallery": [CAT] });
  renderApp("/");
  const bar = within(screen.getByRole("banner"));
  await bar.findByRole("link", { name: "Anmelden" });
  expect(bar.getAllByRole("link").map((link) => link.textContent)).toEqual([
    "Purrfolio",
    "Start",
    "Anmelden",
  ]);
});
