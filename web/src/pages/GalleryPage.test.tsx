import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { CAT } from "../test/data";
import { mockApi, renderApp } from "../test/utils";

test("shows the cats with a link to each", async () => {
  mockApi({
    "GET /api/gallery": [CAT, { ...CAT, id: "other", name: "Aris", status: "reserved" }],
  });
  renderApp("/");
  const luna = await screen.findByRole("link", { name: /Luna/ });
  expect(luna).toHaveAttribute("href", `/cats/${CAT.id}`);
  expect(luna).toHaveTextContent("Chania");
  expect(screen.getByRole("link", { name: /Aris/ })).toHaveTextContent("reserviert");
});

test("filters by what the sheet says and keeps it in the address", async () => {
  const calls = mockApi({ "GET /api/gallery": [CAT] });
  renderApp("/");
  await userEvent.click(await screen.findByRole("button", { name: "Filter" }));
  await userEvent.selectOptions(screen.getByLabelText("Geschlecht"), "weiblich");
  await userEvent.selectOptions(screen.getByLabelText("Region"), "Chania");
  await userEvent.click(screen.getByLabelText("Hunden"));
  await userEvent.click(screen.getByRole("button", { name: "Katzen zeigen" }));

  expect(await screen.findByRole("button", { name: "Filter (3)" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Passende Katzen" })).toBeVisible();
  const search = calls.filter((c) => c.path === "/api/gallery").at(-1)!.search;
  expect(Object.fromEntries(new URLSearchParams(search))).toMatchObject({
    sex: "female",
    region: "Chania",
    good_with_dogs: "true",
  });
});

test("an empty gallery and filters without a match say different things", async () => {
  mockApi({ "GET /api/gallery": [] });
  const { unmount } = renderApp("/");
  expect(await screen.findByText(/Gerade sucht keine Katze/)).toBeVisible();
  unmount();

  renderApp("/?sex=male");
  expect(await screen.findByText("Keine Katze passt zu deinen Filtern.")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Filter zurücksetzen" }));
  expect(await screen.findByText(/Gerade sucht keine Katze/)).toBeVisible();
});

test("a failure can be retried", async () => {
  let works = false;
  mockApi({ "GET /api/gallery": () => (works ? [CAT] : 500) });
  renderApp("/");
  const retry = await screen.findByRole("button", { name: "Noch mal versuchen" });
  works = true;
  await userEvent.click(retry);
  expect(await screen.findByRole("link", { name: /Luna/ })).toBeVisible();
});

test("more cats load on request", async () => {
  const page = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({
      ...CAT,
      id: `${from + i}`,
      name: `Cat${from + i}`,
    }));
  mockApi({
    "GET /api/gallery": ({ search }) => (search.includes("offset=24") ? page(24, 1) : page(0, 24)),
  });
  renderApp("/");
  await userEvent.click(await screen.findByRole("button", { name: "Mehr Katzen" }));
  expect(await screen.findByRole("link", { name: /Cat24/ })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Mehr Katzen" })).toBeNull();
});
