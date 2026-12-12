import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import type { Person } from "../../api/client";
import { ADMIN, ME, OPERATOR, PEOPLE, RESCUER } from "../../test/data";
import "./AdminArea"; // loaded on demand in the app, which can take too long for a test
import { mockApi, renderApp, type Call } from "../../test/utils";

const ANNA = `/api/users/${RESCUER.id}`;
const NIKOS = PEOPLE[3]!;
const PETROS = PEOPLE[4]!;
const KIM = PEOPLE[5]!;

const writes = (calls: Call[]) =>
  calls.filter((c) => c.method !== "GET").map(({ method, path, body }) => [method, path, body]);
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));
const open = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));
const sheet = () => within(screen.getByRole("dialog"));
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

function start(path: string, me: object = ADMIN, routes: Parameters<typeof mockApi>[0] = {}) {
  const calls = mockApi({ "GET /api/me": me, "GET /api/users": PEOPLE, ...routes });
  renderApp(path);
  return calls;
}
const person = (id: string, me: object = ADMIN, routes = {}) =>
  start(`/admin/people/${id}`, me, routes);

test("the team is grouped, people without access last", async () => {
  start("/admin/team");
  await screen.findByRole("region", { name: "Admins" });
  const names = (group: string) =>
    within(screen.getByRole("region", { name: group }))
      .getAllByRole("link")
      .map((link) => link.querySelector("strong")!.textContent);
  expect(names("Admins")).toEqual(["Maria", "Eleni"]);
  expect(names("Retter:innen")).toEqual(["Anna", "Nikos"]);
  expect(names("Ohne Zugang")).toEqual(["Petros"]);
  expect(screen.getAllByRole("heading", { level: 2 }).at(-1)).toHaveTextContent("Ohne Zugang");
  expect(screen.getByRole("link", { name: /Anna/ })).toHaveTextContent("12 Katzen");
  expect(screen.getByRole("link", { name: /Nikos/ })).toHaveTextContent("Noch nie angemeldet");
  expect(screen.getByRole("link", { name: /Petros/ })).toHaveTextContent("5. Januar 2027");
  expect(screen.queryByText(/Kim/)).toBeNull();
});

async function invite(answer: object | number, me: object = ADMIN) {
  const calls = start("/admin/team/invite", me, { "POST /api/users/invite": answer });
  await userEvent.type(await screen.findByLabelText("Name *"), "Sofia");
  await userEvent.type(screen.getByLabelText("E-Mail-Adresse *"), "sofia@example.org");
  return calls;
}

test.each([
  [true, "Sofia ist eingeladen."],
  [false, /ging nicht raus.*http/],
])("an invitation, mail sent: %s", async (mail_sent, text) => {
  const calls = await invite([201, { ...RESCUER, mail_sent }]);
  expect(screen.queryByRole("group")).toBeNull(); // only the operator chooses a role
  await press("Einladung schicken");
  expect(await screen.findByRole("heading", { name: "Team" })).toBeVisible();
  expect(screen.getByText(text)).toBeVisible();
  expect(writes(calls)).toEqual([
    [
      "POST",
      "/api/users/invite",
      { name: "Sofia", email: "sofia@example.org", role: "rescuer", language: "de" },
    ],
  ]);
});

test("the operator can invite admins", async () => {
  const calls = await invite([201, { ...ADMIN, mail_sent: true }], OPERATOR);
  await userEvent.click(screen.getByLabelText(/als Admin/));
  await press("Einladung schicken");
  await screen.findByRole("heading", { name: "Team" });
  expect(writes(calls)[0]![2]).toMatchObject({ role: "admin" });
});

test("somebody who is in already", async () => {
  await invite(409);
  await press("Einladung schicken");
  expect(await screen.findByRole("alert")).toHaveTextContent("schon im Team");
  expect(screen.getByLabelText("Name *")).toHaveValue("Sofia");
});

test("adopters are found by name and email", async () => {
  const other: Person = { ...KIM, id: "x", name: null, email: "someone@example.org" };
  start("/admin/adopters", ADMIN, { "GET /api/users": [...PEOPLE, other] });
  const search = await screen.findByLabelText(/Suchen/);
  expect(screen.getByRole("link", { name: /Kim/ })).toHaveTextContent("11. März 2027");
  await userEvent.type(search, "someone");
  expect(screen.queryByRole("link", { name: /Kim/ })).toBeNull();
  expect(screen.getByRole("link", { name: /someone/ })).toBeVisible();
  await userEvent.type(search, "xyz");
  expect(screen.getByRole("status")).toHaveTextContent("Nichts gefunden zu „someonexyz“");
});

test("cats are handed over to somebody who can look after them", async () => {
  const calls = person(RESCUER.id, ADMIN, { [`POST ${ANNA}/hand-over`]: { cats: 12 } });
  await open("12 Katzen übergeben");
  const options = sheet().getAllByRole("option");
  expect(options.map((option) => option.textContent)).toEqual([
    "Bitte wählen",
    "Maria",
    "Eleni",
    "Nikos",
  ]);
  await userEvent.selectOptions(sheet().getByLabelText("An wen?"), "Nikos");
  await press("Übergeben");
  await closed();
  expect(writes(calls)).toEqual([["POST", `${ANNA}/hand-over`, { rescuer_id: NIKOS.id }]]);
});

test("access is taken only after asking", async () => {
  const calls = person(RESCUER.id, ADMIN, { [`POST ${ANNA}/deactivate`]: 204 });
  await open("Zugang sperren");
  expect(sheet().getByText(/Nach 30 Tagen wird das Konto gelöscht/)).toBeVisible();
  expect(sheet().getByText(/betreut noch 12 Katzen/)).toBeVisible();
  expect(writes(calls)).toEqual([]);
  await userEvent.click(sheet().getByRole("button", { name: "Zugang sperren" }));
  await closed();
  expect(writes(calls)).toEqual([["POST", `${ANNA}/deactivate`, undefined]]);
});

test("access is given back", async () => {
  const path = `/api/users/${PETROS.id}/reactivate`;
  const calls = person(PETROS.id, ADMIN, { [`POST ${path}`]: 204 });
  await open("Zugang wieder geben");
  await waitFor(() => expect(writes(calls)).toEqual([["POST", path, undefined]]));
});

test("only the operator changes roles", async () => {
  const calls = person(RESCUER.id, OPERATOR, { [`PUT ${ANNA}/role`]: PEOPLE[2]! });
  await open("Zum Admin machen");
  expect(writes(calls)).toEqual([]);
  await userEvent.click(sheet().getByRole("button", { name: "Zum Admin machen" }));
  await closed();
  expect(writes(calls)).toEqual([["PUT", `${ANNA}/role`, { role: "admin" }]]);
});

test("an admin doesn't see the button for roles", async () => {
  person(RESCUER.id);
  expect(await screen.findByRole("button", { name: "Zugang sperren" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Zum Admin machen" })).toBeNull();
});

test.each([
  ["another admin", ADMIN.id, { ...ADMIN, id: "other" }],
  ["the operator", OPERATOR.id, ADMIN],
  ["oneself", OPERATOR.id, OPERATOR],
])("there is nothing to do with %s", async (_, id, me) => {
  person(id, me);
  await screen.findByText("Dabei seit");
  expect(screen.queryByRole("button", { name: /Zugang|machen|übergeben/ })).toBeNull();
});

test("an adopter's date of deletion", async () => {
  const path = `/api/users/${ME.id}/expiry`;
  const calls = person(ME.id, ADMIN, { [`PUT ${path}`]: KIM });
  await open("Löschdatum ändern");
  expect(sheet().queryByRole("button", { name: "Wieder automatisch" })).toBeNull();
  const day = sheet().getByLabelText("Konto wird gelöscht am");
  expect(day).toHaveValue("2027-03-11");
  fireEvent.change(day, { target: { value: "2026-01-01" } });
  expect(sheet().getByText(/heute Nacht/)).toBeVisible();
  await press("Speichern");
  await closed();
  expect(writes(calls)).toEqual([["PUT", path, { expires_on: "2026-01-01" }]]);
});

test("a fixed date can be automatic again", async () => {
  const path = `/api/users/${ME.id}/expiry`;
  const calls = person(ME.id, ADMIN, {
    "GET /api/users": [{ ...KIM, expiry_pinned: true }],
    [`PUT ${path}`]: KIM,
  });
  await open("Löschdatum ändern");
  await press("Wieder automatisch");
  await closed();
  expect(writes(calls)).toEqual([["PUT", path, { expires_on: null }]]);
});

test("a failed change says so", async () => {
  person(RESCUER.id, ADMIN, { [`POST ${ANNA}/deactivate`]: 500 });
  await open("Zugang sperren");
  await userEvent.click(sheet().getByRole("button", { name: "Zugang sperren" }));
  expect(await sheet().findByRole("alert")).toBeVisible();
});

test("somebody who doesn't exist", async () => {
  person("nobody");
  expect(await screen.findByRole("heading", { name: "Hier ist nichts" })).toBeVisible();
});
