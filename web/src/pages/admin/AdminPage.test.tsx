import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { ADMIN, ME, MY_CAT, OPERATOR, RESCUER, SETTINGS } from "../../test/data";
import "./AdminArea"; // loaded on demand in the app, which can take too long for a test
import { mockApi, renderApp } from "../../test/utils";

const WAITS = { ...MY_CAT, is_public: false, published_at: null };
const cats = (count: number) => Array.from({ length: count }, (_, n) => ({ ...WAITS, id: `${n}` }));

test.each([
  ["an adopter", ME, ["Start", "Fragen", "Konto"]],
  ["a rescuer", RESCUER, ["Start", "Katzen", "Fragen", "Konto"]],
  ["an admin", ADMIN, ["Start", "Katzen", "Fragen", "Admin"]],
  ["the operator", OPERATOR, ["Start", "Katzen", "Fragen", "Admin"]],
])("%s sees the right links in the bar", async (_, me, links) => {
  mockApi({ "GET /api/me": me, "GET /api/gallery": [] });
  renderApp("/");
  const bar = within(screen.getByRole("navigation"));
  await bar.findByRole("link", { name: "Fragen" });
  expect(bar.getAllByRole("link").map((link) => link.textContent)).toEqual(links);
});

test.each([ME, RESCUER])("nobody else gets in", async (me) => {
  mockApi({ "GET /api/me": me });
  renderApp("/admin");
  expect(await screen.findByRole("heading", { name: "Hier ist nichts" })).toBeVisible();
});

test("the page leads everywhere and to the export", async () => {
  const calls = mockApi({ "GET /api/me": ADMIN });
  renderApp("/admin");
  const places = within(await screen.findByRole("navigation", { name: "Bereiche" }));
  expect(places.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
    "/my/cats/all",
    "/admin/team",
    "/admin/adopters",
    "/admin/history",
    "/admin/settings",
    "/account",
  ]);
  expect(screen.getByRole("link", { name: "Excel-Datei" })).toHaveAttribute(
    "href",
    "/api/export/cats?format=xlsx",
  );
  expect(screen.queryByText(/Freigabe/)).toBeNull();
  expect(calls.some((call) => call.path === "/api/cats")).toBe(false);
});

test.each([
  [0, /Gerade wartet keine Katze/],
  [1, /^Eine Katze wartet/],
  [3, /^3 Katzen warten/],
])("review mode: %i cats wait", async (count, text) => {
  const others = [
    { ...WAITS, id: "a", published_at: "2026-12-01T10:00:00Z" },
    { ...WAITS, id: "b", keep_hidden: true },
    { ...WAITS, id: "c", sex: null },
  ];
  mockApi({
    "GET /api/me": ADMIN,
    "GET /api/settings/public": { ...SETTINGS, publish_mode: "review" },
    "GET /api/cats": [...cats(count), ...others],
  });
  renderApp("/admin");
  const line = await screen.findByText(text);
  if (count > 0) expect(line).toHaveAttribute("href", "/my/cats/all?show=waiting");
});

test("a page below that doesn't exist", async () => {
  mockApi({ "GET /api/me": ADMIN });
  renderApp("/admin/nothing");
  expect(await screen.findByRole("heading", { name: "Hier ist nichts" })).toBeVisible();
});
