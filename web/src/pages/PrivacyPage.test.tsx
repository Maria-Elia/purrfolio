import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { SETTINGS } from "../test/data";
import { mockApi, renderApp } from "../test/utils";

test("names who is responsible and how to reach them", async () => {
  mockApi({ "GET /api/me": 401 });
  renderApp("/datenschutz");
  expect(await screen.findByRole("heading", { level: 1, name: "Datenschutz" })).toBeVisible();
  const address = screen.getByText("Test Rescue", { selector: "address" });
  expect(address).toHaveTextContent("Test RescueHauptstr. 112345 Musterstadt");
  for (const link of screen.getAllByRole("link", { name: "datenschutz@rescue.example" })) {
    expect(link).toHaveAttribute("href", "mailto:datenschutz@rescue.example");
  }
  expect(screen.getAllByRole("link", { name: "Impressum" })[0]).toHaveAttribute(
    "href",
    "https://rescue.example/impressum",
  );
});

test("lists the processors and the facts of this installation", async () => {
  mockApi({
    "GET /api/me": 401,
    "GET /api/settings/public": { ...SETTINGS, adopter_retention_days: 60, session_days: 30 },
  });
  renderApp("/datenschutz");
  const list = (await screen.findByText(/in unserem Auftrag/)).nextElementSibling as HTMLElement;
  expect(
    within(list)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual(SETTINGS.processors);
  expect(screen.getByText(/löschen sich 60 Tage nach/)).toBeVisible();
  expect(screen.getByText(/höchstens 30 Tage/)).toBeVisible();
  expect(screen.getByText(/§ 25 Abs. 2 Nr. 2 TDDDG/)).toBeVisible();
  expect(screen.queryByText(/DeepL/)).toBeNull();
});

test("mentions the translation service only while texts go there", async () => {
  mockApi({ "GET /api/me": 401, "GET /api/settings/public": { ...SETTINGS, translates: true } });
  renderApp("/datenschutz");
  expect(await screen.findByText(/an DeepL SE in Köln/)).toBeVisible();
});

test("links the website's own privacy policy", async () => {
  mockApi({ "GET /api/me": 401 });
  renderApp("/datenschutz");
  expect(
    await screen.findByRole("link", { name: "Zur Datenschutzerklärung der Website" }),
  ).toHaveAttribute("href", "https://rescue.example/datenschutz");
});
