import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { ADMIN, MY_CAT, PEOPLE, RESCUER, SETTINGS } from "../test/data";
import { mockApi, renderApp, type Call } from "../test/utils";

const API = `/api/cats/${MY_CAT.id}`;
const DRAFT = { ...MY_CAT, is_public: false };
const ARCHIVED = {
  ...DRAFT,
  status: "adopted" as const,
  adopted_at: "2026-11-02",
  archived_at: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(),
};

/** An API where `change` is what the cat becomes after any request that writes. */
async function start({
  cat = MY_CAT as object,
  change = {} as object,
  me = ADMIN as object,
  mode = "auto",
}) {
  let current = cat;
  const write = () => (current = { ...current, ...change });
  const calls = mockApi({
    "GET /api/me": me,
    "GET /api/settings/public": { ...SETTINGS, publish_mode: mode },
    "GET /api/users": PEOPLE,
    [`GET ${API}`]: () => current,
    [`POST ${API}/publish`]: write,
    [`POST ${API}/unpublish`]: write,
    [`POST ${API}/reassign`]: write,
    [`POST ${API}/restore`]: write,
  });
  renderApp(`/my/cats/${MY_CAT.id}`);
  await screen.findByRole("heading", { name: "Luna" });
  return calls;
}
const writes = (calls: Call[]) =>
  calls.filter((c) => c.method === "POST").map(({ path, body }) => [path, body]);
const unfold = () => userEvent.click(screen.getByText("Verein", { selector: "summary span" }));

test("rescuers don't see it", async () => {
  await start({ me: RESCUER, cat: DRAFT, mode: "review" });
  expect(screen.queryByText("Verein")).toBeNull();
  expect(screen.queryByRole("button", { name: "Freigeben" })).toBeNull();
});

test("a cat gets another rescuer", async () => {
  const nikos = PEOPLE[3]!;
  const calls = await start({ change: { rescuer_id: nikos.id, rescuer_name: "Nikos" } });
  await unfold();
  await userEvent.click(screen.getByRole("button", { name: /^Retter:in.*Anna/ }));
  const sheet = within(screen.getByRole("dialog"));
  await userEvent.selectOptions(await sheet.findByLabelText("An wen?"), "Nikos");
  expect(sheet.queryByRole("option", { name: "Anna" })).toBeNull();
  await userEvent.click(sheet.getByRole("button", { name: "Speichern" }));
  expect(await screen.findByRole("button", { name: /^Retter:in.*Nikos/ })).toBeVisible();
  expect(writes(calls)).toEqual([[`${API}/reassign`, { rescuer_id: nikos.id }]]);
});

test("its history is one tap away", async () => {
  await start({});
  await unfold();
  expect(screen.getByRole("link", { name: /^Verlauf/ })).toHaveAttribute(
    "href",
    `/admin/cats/${MY_CAT.id}/history`,
  );
});

test("a waiting cat is approved", async () => {
  const change = { published_at: "2026-12-11T10:00:00Z", is_public: true };
  const calls = await start({ cat: DRAFT, change, mode: "review" });
  await userEvent.click(await screen.findByRole("button", { name: "Freigeben" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Freigeben" })).toBeNull());
  expect(writes(calls)).toEqual([[`${API}/publish`, undefined]]);
});

test("approval can be taken back", async () => {
  const calls = await start({
    cat: { ...MY_CAT, published_at: "2026-12-11T10:00:00Z" },
    change: { published_at: null, is_public: false },
    mode: "review",
  });
  await unfold();
  await userEvent.click(await screen.findByRole("button", { name: "Freigabe zurücknehmen" }));
  expect(await screen.findByRole("button", { name: "Freigeben" })).toBeVisible();
  expect(writes(calls)).toEqual([[`${API}/unpublish`, undefined]]);
});

test.each([
  ["without review mode", DRAFT, "auto"],
  ["while something is missing", { ...DRAFT, sex: null }, "review"],
  ["while it is hidden", { ...DRAFT, keep_hidden: true }, "review"],
])("there is nothing to approve %s", async (_, cat, mode) => {
  await start({ cat, mode });
  await unfold();
  expect(screen.queryByRole("button", { name: /Freiga?be/ })).toBeNull();
});

test("an archived cat comes back and can be edited again", async () => {
  const change = { status: "available", adopted_at: null, archived_at: null, is_public: true };
  const calls = await start({ cat: ARCHIVED, change });
  expect(screen.queryByRole("button", { name: /^Name/ })).toBeNull();
  await userEvent.click(await screen.findByRole("button", { name: "Zurückholen" }));
  const sheet = within(screen.getByRole("dialog"));
  expect(sheet.queryByText(/Videos/)).toBeNull();
  expect(writes(calls)).toEqual([]);
  await userEvent.click(sheet.getByRole("button", { name: "Zurückholen" }));
  expect(await screen.findByRole("button", { name: /^Name/ })).toBeVisible();
  expect(writes(calls)).toEqual([[`${API}/restore`, undefined]]);
});

test("after a while the videos of an archived cat are gone", async () => {
  await start({ cat: { ...ARCHIVED, archived_at: "2026-01-01T10:00:00Z" } });
  await userEvent.click(await screen.findByRole("button", { name: "Zurückholen" }));
  expect(within(screen.getByRole("dialog")).getByText(/Videos/)).toBeVisible();
});
