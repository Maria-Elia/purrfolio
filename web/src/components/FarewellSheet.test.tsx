import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import type { StaffCat } from "../api/client";
import { todayIso } from "../lib/birth";
import { MY_CAT, RESCUER } from "../test/data";
import { mockApi, renderApp, type Call } from "../test/utils";

const API = `/api/cats/${MY_CAT.id}`;
const writes = (calls: Call[]) => calls.filter((c) => c.method !== "GET");

async function open(change: Partial<StaffCat> = {}, me: object = RESCUER) {
  const calls = mockApi({
    "GET /api/me": me,
    "GET /api/cats": [],
    [`GET ${API}`]: { ...MY_CAT, ...change },
    [`POST ${API}/adopt`]: MY_CAT,
    [`POST ${API}/deceased`]: MY_CAT,
    [`DELETE ${API}`]: 204,
  });
  renderApp(`/my/cats/${MY_CAT.id}`);
  await userEvent.click(await screen.findByRole("button", { name: "Was ist passiert?" }));
  return calls;
}
const pick = (label: string) => userEvent.click(screen.getByLabelText(label));
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));
const isBackAtTheList = async () =>
  expect(await screen.findByRole("heading", { name: "Meine Katzen" })).toBeVisible();

test("a cat found a home", async () => {
  const calls = await open();
  await pick("Luna hat ein Zuhause gefunden");
  await userEvent.type(screen.getByLabelText(/Notizen zur Familie/), "Familie mit Garten");
  await press("Weiter");
  expect(screen.getByText(/Videos werden nach 30 Tagen gelöscht/)).toBeVisible();
  expect(writes(calls)).toEqual([]);
  await press("Ins Archiv");
  await isBackAtTheList();
  expect(writes(calls)[0]).toMatchObject({
    path: `${API}/adopt`,
    body: { happened_on: todayIso(), details: "Familie mit Garten" },
  });
});

test("a cat died", async () => {
  const calls = await open();
  await pick("Luna ist gestorben");
  await press("Weiter");
  await press("Ins Archiv");
  await isBackAtTheList();
  expect(writes(calls)[0]).toMatchObject({
    path: `${API}/deceased`,
    body: { happened_on: todayIso() },
  });
});

test("the day can't be in the future", async () => {
  const calls = await open();
  await pick("Luna ist gestorben");
  fireEvent.change(screen.getByLabelText("Wann?"), { target: { value: "2099-01-01" } });
  await press("Weiter");
  expect(screen.queryByRole("button", { name: "Ins Archiv" })).toBeNull();
  expect(writes(calls)).toEqual([]);
});

test("a draft can be deleted, after asking", async () => {
  const calls = await open({ is_public: false });
  await pick("Das Profil war ein Versehen");
  await press("Weiter");
  expect(screen.getByText(/nicht rückgängig/)).toBeVisible();
  await press("Endgültig löschen");
  await isBackAtTheList();
  expect(writes(calls)).toMatchObject([{ method: "DELETE", path: API }]);
});

test("rescuers can't delete a public cat", async () => {
  await open();
  expect(screen.queryByLabelText("Das Profil war ein Versehen")).toBeNull();
});

test("admins can delete a public cat", async () => {
  await open({}, { ...RESCUER, role: "admin" });
  expect(screen.getByLabelText("Das Profil war ein Versehen")).toBeVisible();
});

test("nothing more happens to an archived cat", async () => {
  mockApi({
    "GET /api/me": RESCUER,
    [`GET ${API}`]: {
      ...MY_CAT,
      is_public: false,
      status: "adopted",
      adopted_at: "2026-11-02",
      archived_at: "2026-11-02T10:00:00Z",
      adoption_details: "Familie mit Garten",
    },
  });
  renderApp(`/my/cats/${MY_CAT.id}`);
  expect(await screen.findByText("Familie mit Garten")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Was ist passiert?" })).toBeNull();
});

test("a failed goodbye says so", async () => {
  mockApi({
    "GET /api/me": RESCUER,
    [`GET ${API}`]: MY_CAT,
    [`POST ${API}/deceased`]: 500,
  });
  renderApp(`/my/cats/${MY_CAT.id}`);
  await userEvent.click(await screen.findByRole("button", { name: "Was ist passiert?" }));
  await pick("Luna ist gestorben");
  await press("Weiter");
  await press("Ins Archiv");
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("nicht gespeichert"));
});
