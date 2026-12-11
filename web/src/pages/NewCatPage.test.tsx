import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { MY_CAT, RESCUER } from "../test/data";
import { mockApi, renderApp, type Call } from "../test/utils";

const posts = (calls: Call[]) => calls.filter((c) => c.method === "POST");

test("sends only what was filled in, once, and opens the cat", async () => {
  const calls = mockApi({
    "GET /api/me": RESCUER,
    "POST /api/cats": [201, MY_CAT],
    [`GET /api/cats/${MY_CAT.id}`]: MY_CAT,
  });
  renderApp("/my/cats/new");
  await userEvent.type(await screen.findByLabelText("Name"), " Luna ");
  await userEvent.dblClick(screen.getByRole("button", { name: "Weiter" }));
  expect(await screen.findByRole("heading", { name: "Luna" })).toBeVisible();
  expect(posts(calls).map((c) => c.body)).toEqual([{ name: "Luna" }]);
  expect(screen.queryByRole("button", { name: "Weiter" })).toBeNull();
});

test("keeps the words when saving fails", async () => {
  mockApi({ "GET /api/me": RESCUER, "POST /api/cats": 500 });
  renderApp("/my/cats/new");
  await userEvent.type(await screen.findByLabelText("Was weißt du schon?"), "Sehr lieb.");
  await userEvent.click(screen.getByRole("button", { name: "Weiter" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("nicht gespeichert");
  expect(screen.getByLabelText("Was weißt du schon?")).toHaveValue("Sehr lieb.");
});
