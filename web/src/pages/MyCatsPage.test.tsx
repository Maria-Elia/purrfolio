import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { ME, MY_CAT, RESCUER } from "../test/data";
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
  expect(screen.queryByRole("link", { name: "Meine Katzen" })).toBeNull();
  unmount();

  mockApi({ "GET /api/me": RESCUER, "GET /api/gallery": [] });
  renderApp("/");
  expect(await screen.findByRole("link", { name: "Meine Katzen" })).toHaveAttribute(
    "href",
    "/my/cats",
  );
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
