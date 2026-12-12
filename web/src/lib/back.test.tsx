import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { CAT, MY_CAT, RESCUER } from "../test/data";
import { mockApi, renderApp } from "../test/utils";
import { parentOf } from "./back";

const GONE = { ...MY_CAT, archived_at: "2026-11-02T10:00:00Z", status: "adopted" };

function start(path: string, cat: object = MY_CAT) {
  mockApi({
    "GET /api/me": RESCUER,
    "GET /api/gallery": [CAT],
    [`GET /api/gallery/${CAT.id}`]: CAT,
    "GET /api/cats": [cat],
    [`GET /api/cats/${MY_CAT.id}`]: cat,
    "GET /api/threads": [],
  });
  renderApp(path);
}
const go = async (name: string | RegExp) =>
  userEvent.click(await screen.findByRole("link", { name }));
const back = () => userEvent.click(screen.getByRole("button", { name: "Zurück" }));
const sees = (name: string) => screen.findByRole("heading", { level: 1, name });
const HOME = "Wer zieht bei dir ein?";

test.each([
  ["/cats/1", "/"],
  ["/cats/1/ask", "/cats/1"],
  ["/my/cats", "/"],
  ["/my/cats/archive", "/my/cats"],
  ["/my/cats/1", "/my/cats"],
  ["/threads/1", "/threads"],
  ["/threads", "/"],
  ["/account", "/"],
  ["/admin", "/"],
  ["/admin/team", "/admin"],
  ["/admin/team/invite", "/admin/team"],
  ["/admin/cats/1/history", "/my/cats/1"],
])("above %s is %s", (path, parent) => expect(parentOf(path)).toBe(parent));

test.each(["/account", "/my/cats", "/threads"])(
  "%s has its own link in the bar and no back arrow",
  async (path) => {
    start(path);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: "Zurück" })).toBeNull();
  },
);

test("back from an archived cat leads to the archive, then up", async () => {
  start("/my/cats", GONE);
  await go("Archiv");
  await sees("Archiv");
  await go(/Luna/);
  await sees("Luna");
  await back();
  await sees("Archiv");
  await back();
  await sees("Meine Katzen");
  expect(screen.queryByRole("button", { name: "Zurück" })).toBeNull();
});

test("an archived cat opened directly also leads to the archive", async () => {
  start(`/my/cats/${MY_CAT.id}`, GONE);
  await sees("Luna");
  await back();
  await sees("Archiv");
});

test("back from the public page leads to the cat's own page", async () => {
  start(`/my/cats/${MY_CAT.id}`);
  await go("Öffentlich ansehen");
  await screen.findByRole("region", { name: "Fotos" }).catch(() => null);
  await back();
  expect(await screen.findByRole("button", { name: "Katze entfernen" })).toBeVisible();
});

test("back to the gallery keeps the filter", async () => {
  start("/?sex=female");
  await go(/Luna/);
  await back();
  expect(await screen.findByRole("button", { name: /Filter.*1/ })).toBeVisible();
});

test.each(["/", "/account", "/my/cats", `/cats/${CAT.id}`, "/nowhere"])(
  "%s has the same bar, and Purrfolio leads home",
  async (path) => {
    start(path);
    await screen.findByRole("link", { name: "Konto" });
    expect(screen.getAllByRole("banner")).toHaveLength(1);
    await go("Purrfolio");
    await sees(HOME);
  },
);
