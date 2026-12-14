import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { FIELDS } from "../lib/catFields";
import de from "../i18n/de.json";
import { MY_CAT, RESCUER } from "../test/data";
import { mockApi, renderApp, type Call } from "../test/utils";

const VACCINATIONS = `/api/cats/${MY_CAT.id}/vaccinations`;
const posts = (calls: Call[]) => calls.filter((c) => c.method === "POST");
/** A question's field, whatever its mark. */
const field = (label: string) =>
  screen.getByLabelText((text) => text.replace(/ (\*|\(.+\))$/, "") === label);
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

test("every fact has a field, marked * for the gallery or as optional", async () => {
  await open();
  expect(screen.getByLabelText("Name *")).toBeVisible();
  expect(screen.getByRole("group", { name: "Geschlecht *" })).toBeVisible();
  expect(screen.getByLabelText("Alter, ungefähr *")).toBeVisible();
  expect(screen.getByLabelText("Geschichte (optional)")).toBeVisible();
  expect(screen.getByLabelText("Foto oder Video *")).toBeInTheDocument();
  for (const { key } of FIELDS) {
    if (["name", "sex", "birth_date"].includes(key)) continue;
    expect(screen.getByLabelText(`${de.field[key]} (optional)`)).toBeInTheDocument();
  }
  expect(document.querySelectorAll("form :required")).toHaveLength(0);
});

test("the rest is folded away and counts its answers", async () => {
  await open();
  expect(field("Energie")).not.toBeVisible();
  await userEvent.click(screen.getByText("Wesen", { selector: "summary span" }));
  expect(field("Energie")).toBeVisible();
  expect(screen.getByText("0 von 7")).toBeVisible();
  await userEvent.selectOptions(field("Energie"), "aktiv");
  await userEvent.selectOptions(field("Mag Hunde"), "ja");
  expect(screen.getByText("2 von 7")).toBeVisible();
  await userEvent.selectOptions(field("Energie"), "weiß ich noch nicht");
  expect(screen.getByText("1 von 7")).toBeVisible();
});

test("a missing date that is folded away unfolds", async () => {
  await open();
  await userEvent.selectOptions(field("Geimpft"), "RCP");
  expect(field("Geimpft am")).not.toBeVisible();
  fireEvent.invalid(field("Geimpft am"));
  expect(field("Geimpft am")).toBeVisible();
});

test("an undecided sex is an answer", async () => {
  const calls = await open();
  await userEvent.click(screen.getByLabelText("lässt sich noch nicht sagen"));
  await save();
  await isSaved();
  expect(posts(calls)[0]!.body).toEqual({ sex: "unknown" });
});

test("an age becomes a birth date", async () => {
  const calls = await open();
  await userEvent.type(field("Alter, ungefähr"), "2");
  await userEvent.selectOptions(screen.getByLabelText("Einheit"), "Jahre");
  await save();
  await isSaved();
  expect(posts(calls)[0]!.body).toMatchObject({ birth_date_precision: "month" });
});

test.each([
  ["Geimpft", "RCP", "weiß ich noch nicht", "Geimpft am (Pflicht)"],
  ["Vermittlung", "bald zu haben", "sofort zu haben", "Zu haben ab (Pflicht)"],
])("%s: some answers need a date", async (question, answer, none, date) => {
  await open();
  await userEvent.selectOptions(field(question), answer);
  expect(screen.getByLabelText(date)).toBeRequired();
  await userEvent.selectOptions(field(question), none);
  expect(screen.queryByLabelText(date)).toBeNull();
});

test("an empty form is fine", async () => {
  const calls = await open();
  await save();
  await isSaved();
  expect(posts(calls).map((c) => c.body)).toEqual([{}]);
});

test("sends only what was filled in, once, and opens the cat", async () => {
  const calls = await open();
  await userEvent.type(field("Name"), " Luna ");
  await userEvent.dblClick(screen.getByRole("button", { name: "Katze anlegen" }));
  await isSaved();
  expect(posts(calls).map((c) => c.body)).toEqual([{ name: "Luna" }]);
});

test("sends every kind of answer", async () => {
  const calls = await open();
  const pick = (label: string, option: string) => userEvent.selectOptions(field(label), option);
  await userEvent.click(screen.getByLabelText("weiblich"));
  await userEvent.click(screen.getByRole("button", { name: "Geburtsdatum eingeben" }));
  await userEvent.type(field("Geboren am"), "2026-03-14");
  await userEvent.type(field("Geschichte"), "Sehr lieb.");
  await pick("Mag Hunde", "ja");
  await pick("Energie", "aktiv");
  await pick("Mikrochip", "nein");
  await pick("FIV", "negativ");
  await userEvent.type(field("Getestet am"), "2026-11-02");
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
  // It fills in the whole form, which takes a few seconds on a busy machine.
}, 20_000);

test("vaccinations follow the cat", async () => {
  const calls = await open();
  await userEvent.selectOptions(field("Geimpft"), "RCP");
  await userEvent.type(screen.getByLabelText(/Geimpft am/), "2026-10-05");
  expect(field("Noch eine Impfung")).toBeInTheDocument();
  await save();
  await isSaved();
  expect(posts(calls)[1]).toMatchObject({
    path: VACCINATIONS,
    body: { vaccine: "RCP", given_on: "2026-10-05" },
  });
});

test("says so if the vaccinations didn't work", async () => {
  await open(500);
  await userEvent.selectOptions(field("Geimpft"), "RCP");
  await userEvent.type(screen.getByLabelText(/Geimpft am/), "2026-10-05");
  await save();
  await isSaved();
  expect(screen.getByRole("alert")).toHaveTextContent("Die Impfungen wurden nicht gespeichert");
});

test("Enter in a field doesn't send the form", async () => {
  const calls = await open();
  await userEvent.type(field("Name"), "Luna{Enter}");
  expect(posts(calls)).toEqual([]);
});

test("keeps the words when saving fails", async () => {
  mockApi({ "GET /api/me": RESCUER, "POST /api/cats": 500 });
  renderApp("/my/cats/new");
  await userEvent.type(await screen.findByLabelText("Geschichte (optional)"), "Sehr lieb.");
  await save();
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("nicht gespeichert"));
  expect(field("Geschichte")).toHaveValue("Sehr lieb.");
});

test("chosen files are shown, more can be added, and one taken back", async () => {
  await open();
  const photo = new File(["x"], "luna.jpg", { type: "image/jpeg" });
  const video = new File(["y"], "luna.mp4", { type: "video/mp4" });
  await userEvent.upload(screen.getByLabelText("Foto oder Video *"), photo);
  await userEvent.upload(screen.getByLabelText("Foto oder Video"), video);
  expect(document.querySelector("li img")).toHaveAttribute("src", "blob:test");
  expect(document.querySelector("li video")).toHaveAttribute("src", "blob:test#t=0.1");
  expect(screen.queryByText(/^Noch kein Foto/)).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "luna.jpg entfernen" }));
  expect(document.querySelector("li img")).toBeNull();
  expect(document.querySelector("li video")).not.toBeNull();
});

test("a photo the browser can't draw is named instead", async () => {
  await open();
  const photo = new File(["x"], "luna.heic", { type: "image/heic" });
  await userEvent.upload(screen.getByLabelText("Foto oder Video *"), photo);
  fireEvent.error(document.querySelector("li img")!);
  expect(screen.getByText("luna.heic")).toBeVisible();
});

const back = () => userEvent.click(screen.getByRole("button", { name: "Zurück" }));
const asks = () => screen.findByRole("dialog", { name: "Katze verwerfen?" });

test("going back with something filled in asks first", async () => {
  await open();
  await userEvent.type(field("Name"), "Luna");
  await back();
  await asks();
  await userEvent.click(screen.getByRole("button", { name: "Weiter bearbeiten" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(field("Name")).toHaveValue("Luna");

  await back();
  await asks();
  await userEvent.click(screen.getByRole("button", { name: "Verwerfen" }));
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Neue Katze" })).toBeNull());
});

test("an untouched form is left without asking", async () => {
  await open();
  await back();
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Neue Katze" })).toBeNull());
  expect(screen.queryByRole("dialog", { name: "Katze verwerfen?" })).toBeNull();
});

test("a saved cat leaves no question behind", async () => {
  await open();
  await userEvent.type(field("Name"), "Luna");
  await save();
  await isSaved();
  expect(window.history.state?.leaveGuard).toBeUndefined();
});

test("a link to another page asks too, and leads there on discard", async () => {
  await open();
  await userEvent.type(field("Name"), "Luna");
  await userEvent.click(screen.getByRole("link", { name: "Start" }));
  await asks();
  await userEvent.click(screen.getByRole("button", { name: "Weiter bearbeiten" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(field("Name")).toHaveValue("Luna");

  await userEvent.click(screen.getByRole("link", { name: "Start" }));
  await asks();
  await userEvent.click(screen.getByRole("button", { name: "Verwerfen" }));
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Neue Katze" })).toBeNull());
});

test("a field changed and changed back asks nothing", async () => {
  await open();
  await userEvent.type(field("Name"), "Luna");
  await userEvent.clear(field("Name"));
  await userEvent.click(screen.getByRole("link", { name: "Start" }));
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Neue Katze" })).toBeNull());
  expect(screen.queryByRole("dialog", { name: "Katze verwerfen?" })).toBeNull();
});
