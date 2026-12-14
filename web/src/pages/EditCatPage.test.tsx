import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import type { CatWrite } from "../api/client";
import { MY_CAT, RESCUER, SETTINGS } from "../test/data";
import { mockApi, renderApp, type Call } from "../test/utils";

const API = `/api/cats/${MY_CAT.id}`;
const PATH = `/my/cats/${MY_CAT.id}`;

/** An API that remembers changes, and no longer misses what was answered. */
function start(cat = MY_CAT, me: object = RESCUER) {
  let current = cat;
  return mockApi({
    "GET /api/me": me,
    [`GET ${API}`]: () => current,
    [`PATCH ${API}`]: (call: Call) => {
      const change = call.body as CatWrite;
      const missing = current.missing.filter((key) => !(key in change));
      current = { ...current, ...change, missing } as typeof MY_CAT;
      return current;
    },
  });
}
const patches = (calls: Call[]) => calls.filter((c) => c.method === "PATCH").map((c) => c.body);
/** Opens a folded part of the page. */
const unfold = async (name: string) =>
  userEvent.click(await screen.findByText(name, { selector: "summary span" }));

test("an answer is saved and counts", async () => {
  const calls = start();
  renderApp(PATH);
  expect(await screen.findByText("13 von 21 Angaben")).toBeVisible();
  await unfold("Wesen");
  const before = screen.getByText(/^\d von 7$/).textContent!;
  const row = screen.getByRole("button", { name: /^Mag Hunde/ });
  expect(row).toHaveTextContent("eintragen");
  await userEvent.click(row);
  const sheet = screen.getByRole("dialog", { name: "Mag Luna Hunde?" });
  await userEvent.click(within(sheet).getByLabelText("ja"));
  await userEvent.click(within(sheet).getByRole("button", { name: "Speichern" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(patches(calls)).toEqual([{ good_with_dogs: "yes" }]);
  expect(screen.getByRole("button", { name: /^Mag Hunde/ })).toHaveTextContent("ja");
  expect(screen.getByText("14 von 21 Angaben")).toBeVisible();
  expect(screen.getByText(`${Number(before[0]) + 1} von 7`)).toBeVisible();
});

test("what keeps the cat from being public is said and marked", async () => {
  start({ ...MY_CAT, is_public: false, sex: null, missing: [...MY_CAT.missing, "sex"] });
  renderApp(PATH);
  expect(await screen.findByText(/^Es fehlt: .*Geschlecht/)).toBeVisible();
  expect(screen.getByRole("button", { name: /^Geschlecht \*/ })).toBeVisible();
  expect(screen.getByRole("button", { name: /^Name/ })).not.toHaveTextContent("*");
  expect(screen.queryByRole("link", { name: "Öffentlich ansehen" })).toBeNull();
});

test("a public cat has no marks", async () => {
  start();
  renderApp(PATH);
  await screen.findByRole("heading", { name: "Luna" });
  expect(screen.queryByText(/\*$/)).toBeNull();
});

test.each([
  [500, /nicht gespeichert/],
  [422, /Prüf das Datum/],
])("when saving fails with %i, the answer stays", async (status, text) => {
  mockApi({ "GET /api/me": RESCUER, [`GET ${API}`]: MY_CAT, [`PATCH ${API}`]: status });
  renderApp(PATH);
  await unfold("Farbe und Ort");
  await userEvent.click(screen.getByRole("button", { name: /^Farbe/ }));
  await userEvent.type(screen.getByRole("textbox"), "rot getigert");
  await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(text);
  expect(screen.getByRole("textbox")).toHaveValue("rot getigert");
});

test("an age is enough", async () => {
  const calls = start({ ...MY_CAT, birth_date: null, missing: ["birth_date"] });
  renderApp(PATH);
  await userEvent.click(await screen.findByRole("button", { name: /^Alter/ }));
  await userEvent.type(screen.getByLabelText("Wie viele?"), "3");
  await userEvent.selectOptions(screen.getByLabelText("Einheit"), "Wochen");
  await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
  await waitFor(() =>
    expect(patches(calls)).toEqual([
      { birth_date: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), birth_date_precision: "day" },
    ]),
  );
});

test("a date is only asked for when it matters", async () => {
  const calls = start();
  renderApp(PATH);
  await unfold("Vermittlung und Galerie");
  await userEvent.click(screen.getByRole("button", { name: /^Vermittlung/ }));
  expect(screen.queryByLabelText("Datum")).toBeNull();
  await userEvent.click(screen.getByLabelText("bald zu haben"));
  await userEvent.type(screen.getByLabelText("Datum"), "2027-03-07");
  await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
  await waitFor(() =>
    expect(patches(calls)).toEqual([{ status: "available_from", available_from: "2027-03-07" }]),
  );
});

test("vaccinations are added and removed", async () => {
  const calls = mockApi({
    "GET /api/me": RESCUER,
    [`GET ${API}`]: MY_CAT,
    [`POST ${API}/vaccinations`]: [201, MY_CAT.vaccinations[0]],
    [`DELETE ${API}/vaccinations/${MY_CAT.vaccinations[0]!.id}`]: 204,
  });
  renderApp(PATH);
  await unfold("Gesundheit");
  await userEvent.click(screen.getByRole("button", { name: /^Geimpft/ }));
  await userEvent.selectOptions(screen.getByLabelText("Impfung"), "RCP");
  await userEvent.type(screen.getByLabelText("Datum"), "2026-10-05");
  await userEvent.click(screen.getByRole("button", { name: "Hinzufügen" }));
  await userEvent.click(screen.getByRole("button", { name: /Tollwut .* entfernen/ }));
  await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
  expect(calls.find((c) => c.method === "POST")!.body).toEqual({
    vaccine: "RCP",
    given_on: "2026-10-05",
  });
});

test.each([
  ["someone else's cat", { rescuer_id: "someone-else" }],
  ["an archived cat", { archived_at: "2026-11-02T10:00:00Z", status: "adopted" as const }],
])("%s can only be looked at", async (_, change) => {
  start({ ...MY_CAT, ...change });
  renderApp(PATH);
  await screen.findByRole("heading", { name: "Luna" });
  expect(screen.getByText("Name")).toBeVisible();
  expect(screen.queryByRole("button", { name: /^Name/ })).toBeNull();
  expect(screen.queryByRole("button", { name: "Katze entfernen" })).toBeNull();
});

test("an admin may edit any cat", async () => {
  start({ ...MY_CAT, rescuer_id: "someone-else" }, { ...RESCUER, role: "admin" });
  renderApp(PATH);
  expect(await screen.findByRole("button", { name: /^Name/ })).toBeVisible();
});

test("while translation is on, the text fields say where the texts go", async () => {
  mockApi({
    "GET /api/settings/public": { ...SETTINGS, translation_enabled: true },
    "GET /api/me": RESCUER,
    [`GET ${API}`]: MY_CAT,
  });
  renderApp(PATH);
  await userEvent.click(await screen.findByRole("button", { name: /^Geschichte/ }));
  const sheet = within(screen.getByRole("dialog"));
  expect(sheet.getByRole("textbox")).toHaveAccessibleDescription(/an DeepL/);
});

test("the line names Microsoft when Microsoft translates", async () => {
  mockApi({
    "GET /api/settings/public": {
      ...SETTINGS,
      translation_enabled: true,
      translator: "microsoft",
    },
    "GET /api/me": RESCUER,
    [`GET ${API}`]: MY_CAT,
  });
  renderApp(PATH);
  await userEvent.click(await screen.findByRole("button", { name: /^Geschichte/ }));
  const sheet = within(screen.getByRole("dialog"));
  expect(sheet.getByRole("textbox")).toHaveAccessibleDescription(/an Microsoft/);
});

test("without translation there is no such line", async () => {
  start();
  renderApp(PATH);
  await userEvent.click(await screen.findByRole("button", { name: /^Geschichte/ }));
  expect(within(screen.getByRole("dialog")).queryByText(/DeepL/)).toBeNull();
});
