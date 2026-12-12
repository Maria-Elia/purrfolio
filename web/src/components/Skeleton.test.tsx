import { screen, waitForElementToBeRemoved } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

test("trying again shows that it is under way, and what came of it", async () => {
  let works = false;
  mockApi({ "GET /api/me": RESCUER, "GET /api/cats": () => (works ? [MY_CAT] : 500) });
  renderApp("/my/cats");
  await userEvent.click(await screen.findByRole("button", { name: "Noch mal versuchen" }));
  const busy = screen.getByRole("button", { name: "Wird versucht" });
  expect(busy).toHaveAttribute("aria-disabled", "true");
  expect(busy).toHaveFocus();
  expect(await screen.findByText(/Klappt immer noch nicht/)).toBeVisible();
  works = true;
  await userEvent.click(screen.getByRole("button", { name: "Noch mal versuchen" }));
  expect(await screen.findByRole("link", { name: /Luna/ })).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});
