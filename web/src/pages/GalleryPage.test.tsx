import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { visitShuffle } from "../api/queries";
import { CAT, SETTINGS } from "../test/data";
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

test("the first cat that isn't reserved is the large one, with its story", async () => {
  const calls = mockApi({
    "GET /api/gallery": [
      { ...CAT, id: "a", name: "Aris", status: "reserved", description: "Mag Sonne." },
      { ...CAT, id: "b", name: "Zoe", description: "Schläft gern." },
    ],
  });
  renderApp("/");
  expect(await screen.findByText("Schläft gern.")).toBeVisible();
  expect(screen.queryByText("Mag Sonne.")).toBeNull();
  const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
  expect(hrefs.filter((href) => href?.startsWith("/cats/"))).toEqual(["/cats/b", "/cats/a"]);
  expect(screen.getByRole("heading", { name: "2 Katzen" })).toBeVisible();
  expect(calls.find((c) => c.path === "/api/gallery")!.search).toMatch(/shuffle=\d+/);
});

test("a card says in a few words what the cat is like", async () => {
  mockApi({
    "GET /api/gallery": [
      { ...CAT, affection: 5, indoor_only: "yes", good_with_dogs: "yes", energy: 2 },
      {
        ...CAT,
        id: "x",
        name: "Aris",
        affection: null,
        energy: null,
        good_with_cats: "unknown",
        good_with_dogs: "no",
      },
    ],
  });
  renderApp("/");
  const luna = await screen.findByRole("link", { name: /Luna/ });
  expect(luna).toHaveTextContent("sehr verschmust, nur drinnen, mag Katzen und Hunde");
  expect(luna).not.toHaveTextContent("ruhig");
  // What speaks against a cat is on its own page.
  expect(screen.getByRole("link", { name: /Aris/ })).not.toHaveTextContent("Hunde");
});

test("the gallery shows outlines while it loads", async () => {
  mockApi({ "GET /api/gallery": [CAT] });
  renderApp("/");
  expect(screen.getByRole("status")).toHaveTextContent("Katzen werden geladen");
  await screen.findByRole("link", { name: /Luna/ });
  expect(screen.queryByRole("status")).toBeNull();
});

test("links how an adoption works, once the rescue wrote it down", async () => {
  mockApi({
    "GET /api/gallery": [CAT],
    "GET /api/settings/public": { ...SETTINGS, adoption_text_de: "Schutzgebühr 250 Euro." },
  });
  renderApp("/");
  await userEvent.click(await screen.findByRole("link", { name: "So läuft eine Adoption" }));
  expect(
    await screen.findByRole("heading", { level: 1, name: "So läuft eine Adoption" }),
  ).toBeVisible();
  expect(screen.getByText("Schutzgebühr 250 Euro.")).toBeVisible();
});

test("without that text the gallery shows no link", async () => {
  mockApi({ "GET /api/gallery": [CAT] });
  renderApp("/");
  await screen.findByRole("link", { name: /Luna/ });
  expect(screen.queryByRole("link", { name: "So läuft eine Adoption" })).toBeNull();
});

test("the gallery is mixed once per visit, the same after reloading", () => {
  const first = visitShuffle();
  expect(first).toBeGreaterThan(0);
  expect(visitShuffle()).toBe(first);
  sessionStorage.clear(); // a new visit
  const values = new Set(Array.from({ length: 5 }, () => (sessionStorage.clear(), visitShuffle())));
  expect(values.size).toBeGreaterThan(1);
});
