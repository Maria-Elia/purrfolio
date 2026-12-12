import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import store from "../../../../api/src/purrfolio/settings_store.py?raw";
import { SETTINGS as FIELDS } from "../../lib/settings";
import { ADMIN, OPERATOR } from "../../test/data";
import "./AdminArea"; // loaded on demand in the app, which can take too long for a test
import { mockApi, renderApp, type Call } from "../../test/utils";

const VALUES = {
  publish_mode: "auto",
  adoption_text_de: null,
  adoption_text_en: null,
  impressum_url: "https://rescue.example/impressum",
  privacy_url: null,
  unanswered_thread_hours: 48,
  max_photos_per_cat: 10,
  max_videos_per_cat: 3,
  max_video_seconds: 30,
  max_video_upload_mb: 200,
  adopter_retention_days: 90,
  archive_video_grace_days: 30,
  translation_enabled: false,
  translation_monthly_char_cap: 400000,
};
const ORG: string[] = FIELDS.org.map((field) => field.key);

async function start(me: typeof ADMIN, put: number | object = {}) {
  const list = Object.entries(VALUES).map(([key, value]) => ({
    key,
    value,
    scope: ORG.includes(key) ? "org" : "operator",
    editable: me.role === "operator" || ORG.includes(key),
  }));
  const saves = Object.fromEntries(
    Object.keys(VALUES).map((key) => [`PUT /api/settings/${key}`, put]),
  );
  const calls = mockApi({ "GET /api/me": me, "GET /api/settings": list, ...saves });
  renderApp("/admin/settings");
  await screen.findByRole("region", { name: "Verein" });
  return calls;
}
const puts = (calls: Call[]) =>
  calls.filter((c) => c.method === "PUT").map(({ path, body }) => [path, body]);
const rows = () => within(screen.getByRole("main")).getAllByRole("button", { name: /./ });
const open = async (name: RegExp) => {
  await userEvent.click(screen.getByRole("button", { name }));
  return within(screen.getByRole("dialog"));
};
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

test("every setting of the API can be changed here, with the same limits", () => {
  const registry = [
    ...store.matchAll(/"(\w+)": _setting\(\w+, [\w"]+, (?:_int\((\w+), (\w+)\))?/g),
  ];
  const number = (text?: string) => (text ? Number(text.replaceAll("_", "")) : undefined);
  const expected = registry.map(([, key, min, max]) => [key, number(min), number(max)]);
  const here = [...FIELDS.operator, ...FIELDS.org].map(({ key, min, max }) => [key, min, max]);
  expect(expected.length).toBeGreaterThan(8);
  expect(new Set(here.map(String))).toEqual(new Set(expected.map(String)));
});

test("an admin changes the organisation's settings only", async () => {
  await start(ADMIN);
  const names = rows().map((row) => row.textContent);
  expect(
    names.filter((name) => /^(Neue Katzen|Impressum|Datenschutz|Erinnerung)/.test(name!)),
  ).toHaveLength(4);
  expect(screen.queryByRole("button", { name: /Fotos pro Katze/ })).toBeNull();
  expect(screen.getByText("90 Tage")).toBeVisible();
  expect(screen.getByText("Übersetzung")).toBeVisible();
  expect(screen.queryByRole("button", { name: /Übersetz/ })).toBeNull();
});

test("the operator turns translation on and learns what that means", async () => {
  const calls = await start(OPERATOR);
  expect(screen.getByText("400.000 Zeichen")).toBeVisible();
  const sheet = await open(/^Übersetzung/);
  expect(sheet.getByText(/an DeepL/)).toBeVisible();
  expect(sheet.queryByText(/Bestehende bleiben/)).toBeNull();
  await userEvent.click(sheet.getByLabelText("an"));
  expect(sheet.getByText(/Bestehende bleiben/)).toBeVisible();
  await userEvent.click(sheet.getByRole("button", { name: "Speichern" }));
  await closed();
  expect(puts(calls)).toEqual([["/api/settings/translation_enabled", { value: true }]]);
});

test("the operator changes all", async () => {
  const calls = await start(OPERATOR);
  const sheet = await open(/^Fotos pro Katze/);
  const input = sheet.getByLabelText("Höchstens");
  expect(input).toHaveAttribute("max", "50");
  fireEvent.change(input, { target: { value: "12" } });
  await userEvent.click(sheet.getByRole("button", { name: "Speichern" }));
  await closed();
  expect(puts(calls)).toEqual([["/api/settings/max_photos_per_cat", { value: 12 }]]);
});

test("an address can be taken away", async () => {
  const calls = await start(ADMIN);
  const sheet = await open(/^Impressum/);
  await userEvent.clear(sheet.getByLabelText("Adresse der Seite"));
  await userEvent.click(sheet.getByRole("button", { name: "Speichern" }));
  await closed();
  expect(puts(calls)).toEqual([["/api/settings/impressum_url", { value: null }]]);
});

test("review mode says what happens, and everybody learns of it", async () => {
  const calls = await start(ADMIN);
  const before = calls.filter((c) => c.path === "/api/settings/public").length;
  const sheet = await open(/^Neue Katzen/);
  expect(sheet.queryByText(/bleibt es/)).toBeNull();
  await userEvent.click(sheet.getByLabelText("erst nach Freigabe"));
  expect(sheet.getByText(/Was schon öffentlich ist, bleibt es/)).toBeVisible();
  await userEvent.click(sheet.getByRole("button", { name: "Speichern" }));
  await closed();
  expect(puts(calls)).toEqual([["/api/settings/publish_mode", { value: "review" }]]);
  await waitFor(() =>
    expect(calls.filter((c) => c.path === "/api/settings/public").length).toBeGreaterThan(before),
  );
});

test("fewer days come with a warning", async () => {
  await start(OPERATOR);
  const sheet = await open(/^Konten von Interessierten/);
  const input = sheet.getByLabelText("Tage");
  fireEvent.change(input, { target: { value: "100" } });
  expect(sheet.queryByText(/ab heute Nacht/)).toBeNull();
  fireEvent.change(input, { target: { value: "30" } });
  expect(sheet.getByText(/ab heute Nacht/)).toBeVisible();
});

test("a refused value can be corrected", async () => {
  await start(ADMIN, 422);
  const sheet = await open(/^Impressum/);
  await userEvent.click(sheet.getByRole("button", { name: "Speichern" }));
  expect(await sheet.findByRole("alert")).toHaveTextContent("Dieser Wert geht nicht");
  expect(sheet.getByLabelText("Adresse der Seite")).toHaveValue(VALUES.impressum_url);
});

test("an admin writes how an adoption works", async () => {
  const calls = await start(ADMIN);
  const sheet = await open(/^So läuft eine Adoption \(Deutsch\)/);
  expect(sheet.getByText(/Schutzgebühr, Vertrag/)).toBeVisible();
  await userEvent.type(sheet.getByLabelText("Text"), "  Schutzgebühr 250 Euro.  ");
  await userEvent.click(sheet.getByRole("button", { name: "Speichern" }));
  await closed();
  expect(puts(calls)).toEqual([
    ["/api/settings/adoption_text_de", { value: "Schutzgebühr 250 Euro." }],
  ]);
});
