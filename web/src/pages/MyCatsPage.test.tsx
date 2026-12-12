import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { ADMIN, ME, MY_CAT, RESCUER, SETTINGS } from "../test/data";
import { mockApi, renderApp } from "../test/utils";

const API = "GET /api/cats";
const as = (cats: object[], me: object = RESCUER) => mockApi({ "GET /api/me": me, [API]: cats });

test("is for rescuers only", async () => {
  mockApi();
  const { unmount } = renderApp("/my/cats");
  expect(await screen.findByRole("heading", { name: "Anmelden" })).toBeVisible();
  unmount();

  const calls = as([], ME);
  renderApp("/my/cats");
  expect(await screen.findByRole("heading", { name: "Hier ist nichts" })).toBeVisible();
  expect(calls.some((c) => c.path === "/api/cats")).toBe(false);
});

test("only rescuers and admins see the link", async () => {
  mockApi({ "GET /api/me": ME, "GET /api/gallery": [] });
  const { unmount } = renderApp("/");
  expect(await screen.findByRole("link", { name: "Konto" })).toBeVisible();
  expect(screen.queryByRole("link", { name: "Katzen" })).toBeNull();
  unmount();

  mockApi({ "GET /api/me": RESCUER, "GET /api/gallery": [] });
  renderApp("/");
  expect(await screen.findByRole("link", { name: "Katzen" })).toHaveAttribute("href", "/my/cats");
});

test("says where each cat stands", async () => {
  const draft = { is_public: false, media: [], drawing: null };
  as([
    { ...MY_CAT, id: "1", name: "Luna" },
    { ...MY_CAT, id: "2", name: "Filou", status: "reserved" },
    { ...MY_CAT, ...draft, id: "3", name: null, birth_date: null, drawing: "tabby" },
    { ...MY_CAT, ...draft, id: "4", name: "Aris" },
    { ...MY_CAT, id: "5", name: "Zoe", is_public: false, keep_hidden: true },
    { ...MY_CAT, id: "6", name: "Maya", is_public: false },
  ]);
  renderApp("/my/cats");
  const row = async (name: RegExp) => await screen.findByRole("link", { name });
  expect(await row(/^Luna/)).toHaveTextContent("Öffentlich, sofort zu haben13 von 21 Angaben");
  expect(await row(/^Filou/)).toHaveTextContent("Öffentlich, reserviert");
  const unnamed = await row(/^Ohne Namen/);
  expect(unnamed).toHaveTextContent("Noch nicht öffentlichEs fehlt: Name und Geburtsdatum");
  expect(within(unnamed).getByRole("presentation")).toHaveAttribute("src", "/drawings/tabby.svg");
  expect(await row(/^Aris/)).toHaveTextContent("Es fehlt: Foto");
  expect(await row(/^Zoe/)).toHaveTextContent("Versteckt");
  expect(await row(/^Maya/)).toHaveTextContent("Wartet auf Freigabe");
});

test("all cats and the archive", async () => {
  const gone = { status: "adopted", adopted_at: "2026-11-02", archived_at: "2026-11-02T10:00:00Z" };
  const calls = as([{ ...MY_CAT, ...gone, is_public: false }]);
  const { unmount } = renderApp("/my/cats/archive");
  expect(await screen.findByText("Zuhause gefunden am 2. November 2026")).toBeVisible();
  expect(screen.queryByRole("link", { name: "Neue Katze" })).toBeNull();
  unmount();
  renderApp("/my/cats/all");
  await screen.findByRole("heading", { name: "Alle Katzen im Verein" });
  await screen.findByRole("link", { name: /Luna/ });
  const searches = calls.filter((c) => c.path === "/api/cats").map((c) => c.search);
  expect(searches[0]).toContain("mine=false&archived=true");
  expect(searches[1]).toContain("mine=false&archived=false");
});

test("without cats it invites to add one", async () => {
  as([]);
  renderApp("/my/cats");
  expect(await screen.findByText(/Noch keine Katze/)).toBeVisible();
  expect(screen.getByRole("link", { name: "Neue Katze" })).toHaveAttribute("href", "/my/cats/new");
});

const APPROVED = { ...MY_CAT, published_at: "2026-12-02T10:00:00Z" };
const FOUR = [
  { ...APPROVED, id: "1", name: "Luna" },
  { ...APPROVED, id: "2", name: "Filou", rescuer_id: "n", rescuer_name: "Nikos" },
  { ...MY_CAT, id: "3", name: "Maya", rescuer_id: null, rescuer_name: null, is_public: false },
  { ...MY_CAT, id: "4", name: null, is_public: false, sex: null },
];
const names = () =>
  screen
    .queryAllByRole("link", { name: /Angaben|Es fehlt|Wartet/ })
    .map((link) => link.querySelector("strong")!.textContent);

test("cats are found by their name and their rescuer's", async () => {
  as(FOUR);
  renderApp("/my/cats/all");
  const search = await screen.findByLabelText(/Suchen/);
  expect(names()).toEqual(["Luna", "Filou", "Maya", "Ohne Namen"]);
  expect(screen.getByRole("link", { name: /^Filou/ })).toHaveTextContent("Bei Nikos");
  expect(screen.getByRole("link", { name: /^Maya/ })).toHaveTextContent("Ohne Retter:in");
  await userEvent.type(search, "lun");
  expect(names()).toEqual(["Luna"]);
  await userEvent.clear(search);
  await userEvent.type(search, "nik");
  expect(names()).toEqual(["Filou"]);
  await userEvent.type(search, "x");
  expect(names()).toEqual([]);
  expect(screen.getByRole("status")).toHaveTextContent("Nichts gefunden zu „nikx“");
});

test("the list can be narrowed down", async () => {
  mockApi({
    "GET /api/me": ADMIN,
    "GET /api/settings/public": { ...SETTINGS, publish_mode: "review" },
    [API]: FOUR,
  });
  renderApp("/my/cats/all?show=waiting");
  await screen.findByRole("option", { name: "wartet auf Freigabe" });
  const show = screen.getByLabelText("Zeigen");
  expect(names()).toEqual(["Maya"]);
  await userEvent.selectOptions(show, "nicht öffentlich");
  expect(names()).toEqual(["Maya", "Ohne Namen"]);
  await userEvent.selectOptions(show, "ohne Retter:in");
  expect(names()).toEqual(["Maya"]);
  await userEvent.selectOptions(show, "alle");
  expect(names()).toHaveLength(4);
});

test("going back keeps the search and the choice", async () => {
  mockApi({ "GET /api/me": RESCUER, [API]: FOUR, "GET /api/cats/3": FOUR[2]! });
  renderApp("/my/cats/all");
  await userEvent.selectOptions(await screen.findByLabelText("Zeigen"), "nicht öffentlich");
  await userEvent.type(screen.getByLabelText(/Suchen/), "maya");
  await new Promise((resolve) => setTimeout(resolve, 350)); // it reaches the address a bit later
  await userEvent.click(screen.getByRole("link", { name: /^Maya/ }));
  await screen.findByRole("heading", { name: "Maya" });
  await userEvent.click(screen.getByRole("button", { name: "Zurück" }));
  expect(await screen.findByLabelText(/Suchen/)).toHaveValue("maya");
  expect(screen.getByLabelText("Zeigen")).toHaveDisplayValue("nicht öffentlich");
  expect(names()).toEqual(["Maya"]);
});

test("rescuers have nothing to approve, and the archive has no choice", async () => {
  mockApi({
    "GET /api/me": RESCUER,
    "GET /api/settings/public": { ...SETTINGS, publish_mode: "review" },
    [API]: FOUR,
  });
  const { unmount } = renderApp("/my/cats/all?show=waiting");
  await screen.findByLabelText("Zeigen");
  expect(screen.queryByRole("option", { name: "wartet auf Freigabe" })).toBeNull();
  expect(names()).toHaveLength(4);
  unmount();
  renderApp("/my/cats/archive");
  await screen.findByLabelText(/Suchen/);
  expect(screen.queryByLabelText("Zeigen")).toBeNull();
});
