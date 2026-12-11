import { screen, waitForElementToBeRemoved } from "@testing-library/react";
import { expect, test } from "vitest";
import { CAT, MY_CAT, RESCUER, THREAD } from "../test/data";
import { mockApi, renderApp } from "../test/utils";

test.each([
  `/cats/${CAT.id}`,
  `/cats/${CAT.id}/ask`,
  "/threads",
  `/threads/${THREAD.id}`,
  "/my/cats",
  `/my/cats/${MY_CAT.id}`,
  "/account",
])("%s shows an outline while it loads", async (path) => {
  mockApi({
    "GET /api/me": RESCUER,
    [`GET /api/gallery/${CAT.id}`]: CAT,
    "GET /api/threads": [],
    [`GET /api/threads/${THREAD.id}`]: THREAD,
    "GET /api/cats": [MY_CAT],
    [`GET /api/cats/${MY_CAT.id}`]: MY_CAT,
  });
  renderApp(path);
  expect(screen.getByText("Wird geladen")).toBeInTheDocument();
  await waitForElementToBeRemoved(() => screen.queryByText("Wird geladen"));
});

test("an outline gives way to the problem", async () => {
  mockApi({ "GET /api/me": RESCUER, "GET /api/cats": 500 });
  renderApp("/my/cats");
  expect(await screen.findByRole("button", { name: "Noch mal versuchen" })).toBeVisible();
  expect(screen.queryByText("Wird geladen")).toBeNull();
});
