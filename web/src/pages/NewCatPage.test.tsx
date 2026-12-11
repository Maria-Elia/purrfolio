import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { FIELDS } from "../lib/catFields";
import de from "../i18n/de.json";
import { MY_CAT, RESCUER } from "../test/data";
import { mockApi, renderApp, type Call } from "../test/utils";

const VACCINATIONS = `/api/cats/${MY_CAT.id}/vaccinations`;
const posts = (calls: Call[]) => calls.filter((c) => c.method === "POST");
const save = () => userEvent.click(screen.getByRole("button", { name: "Katze anlegen" }));
const isSaved = async () =>
  expect(await screen.findByRole("heading", { name: "Luna" })).toBeVisible();

async function open(vaccination: object | number = 201) {
  const calls = mockApi({
    "GET /api/me": RESCUER,
    "POST /api/cats": [201, MY_CAT],
    [`GET /api/cats/${MY_CAT.id}`]: MY_CAT,
    [`POST ${VACCINATIONS}`]: vaccination,
  });
  renderApp("/my/cats/new");
  await screen.findByRole("heading", { name: "Neue Katze" });
  return calls;
}

test("every fact has a field, and none is required", async () => {
  await open();
  for (const { key } of FIELDS) expect(screen.getByLabelText(de.field[key])).toBeVisible();
  expect(screen.getByLabelText("Foto oder Video")).toBeInTheDocument();
  expect(document.querySelectorAll("form :required")).toHaveLength(0);
  expect(screen.getAllByText(/Kein Feld ist Pflicht/)).toHaveLength(2);
});

test("every section says it is optional", async () => {
  await open();
  const headings = screen.getAllByRole("heading", { level: 2 });
  expect(headings).toHaveLength(6);
  for (const heading of headings) expect(heading).toHaveTextContent("(optional)");
});

test.each([
  ["Geimpft", "RCP", "weiß ich noch nicht", "Geimpft am *"],
  ["Vermittlung", "bald zu haben", "sofort zu haben", "Zu haben ab *"],
])("%s: only an answer that needs a date marks it with *", async (field, answer, none, date) => {
  await open();
  const note = "Nur Felder mit * sind Pflicht.";
  expect(screen.queryByText(note)).toBeNull();
  await userEvent.selectOptions(screen.getByLabelText(field), answer);
  expect(screen.getByLabelText(date)).toBeRequired();
  expect(screen.getByText(note)).toBeVisible();
  await userEvent.selectOptions(screen.getByLabelText(field), none);
  expect(screen.queryByLabelText(date)).toBeNull();
  expect(screen.queryByText(note)).toBeNull();
});

test("an empty form is fine", async () => {
  const calls = await open();
  await save();
  await isSaved();
  expect(posts(calls).map((c) => c.body)).toEqual([{}]);
});

test("sends only what was filled in, once, and opens the cat", async () => {
  const calls = await open();
  await userEvent.type(screen.getByLabelText("Name"), " Luna ");
  await userEvent.dblClick(screen.getByRole("button", { name: "Katze anlegen" }));
  await isSaved();
  expect(posts(calls).map((c) => c.body)).toEqual([{ name: "Luna" }]);
});

test("sends every kind of answer", async () => {
  const calls = await open();
  const pick = (label: string, option: string) =>
    userEvent.selectOptions(screen.getByLabelText(label), option);
  await pick("Geschlecht", "weiblich");
  await pick("Geboren", "Geburtsdatum eingeben");
  await userEvent.type(screen.getByLabelText("Datum"), "2026-03-14");
  await userEvent.type(screen.getByLabelText("Geschichte"), "Sehr lieb.");
  await pick("Mag Hunde", "ja");
  await pick("Energie", "aktiv");
  await pick("Mikrochip", "nein");
  await pick("FIV", "negativ");
  await userEvent.type(screen.getByLabelText("Getestet am"), "2026-11-02");
  await pick("Vermittlung", "reserviert");
  await pick("Galerie", "nein, verstecken");
  await userEvent.click(screen.getByLabelText("tricolor"));
  await save();
  await isSaved();
  expect(posts(calls)[0]!.body).toEqual({
    sex: "female",
    birth_date: "2026-03-14",
    birth_date_precision: "day",
    description: "Sehr lieb.",
    description_lang: "de",
    good_with_dogs: "yes",
    energy: 4,
    microchip: false,
    fiv: "negative",
    fiv_tested_at: "2026-11-02",
    status: "reserved",
    available_from: null,
    keep_hidden: true,
    drawing: "calico",
  });
});

test("an age without a number is left out", async () => {
  const calls = await open();
  await userEvent.selectOptions(screen.getByLabelText("Geboren"), "Alter schätzen");
  await save();
  await isSaved();
  expect(posts(calls)[0]!.body).toEqual({});
});

test("vaccinations follow the cat", async () => {
  const calls = await open();
  await userEvent.selectOptions(screen.getByLabelText("Geimpft"), "RCP");
  await userEvent.type(screen.getByLabelText(/Geimpft am/), "2026-10-05");
  expect(screen.getByLabelText("Noch eine Impfung")).toBeVisible();
  await save();
  await isSaved();
  expect(posts(calls)[1]).toMatchObject({
    path: VACCINATIONS,
    body: { vaccine: "RCP", given_on: "2026-10-05" },
  });
});

test("says so if the vaccinations didn't work", async () => {
  await open(500);
  await userEvent.selectOptions(screen.getByLabelText("Geimpft"), "RCP");
  await userEvent.type(screen.getByLabelText(/Geimpft am/), "2026-10-05");
  await save();
  await isSaved();
  expect(screen.getByRole("alert")).toHaveTextContent("Die Impfungen wurden nicht gespeichert");
});

test("Enter in a field doesn't send the form", async () => {
  const calls = await open();
  await userEvent.type(screen.getByLabelText("Name"), "Luna{Enter}");
  expect(posts(calls)).toEqual([]);
});

test("keeps the words when saving fails", async () => {
  mockApi({ "GET /api/me": RESCUER, "POST /api/cats": 500 });
  renderApp("/my/cats/new");
  await userEvent.type(await screen.findByLabelText("Geschichte"), "Sehr lieb.");
  await save();
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("nicht gespeichert"));
  expect(screen.getByLabelText("Geschichte")).toHaveValue("Sehr lieb.");
});
