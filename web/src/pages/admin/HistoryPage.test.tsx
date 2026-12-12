import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import type { AuditEntry } from "../../api/client";
import { ADMIN, MY_CAT } from "../../test/data";
import "./AdminArea"; // loaded on demand in the app, which can take too long for a test
import { mockApi, renderApp, type Call } from "../../test/utils";

const ENTRY: AuditEntry = {
  id: "e0",
  actor_id: ADMIN.id,
  actor_name: "Eleni",
  entity: "cat",
  entity_id: MY_CAT.id,
  entity_name: "Luna",
  entity_exists: true,
  action: "update",
  changes: { good_with_dogs: ["no", "yes"] },
  created_at: "2026-12-11T14:05:00Z",
};
const many = (count: number, from = 0): AuditEntry[] =>
  Array.from({ length: count }, (_, n) => ({ ...ENTRY, id: `e${from + n}` }));
const searches = (calls: Call[]) =>
  calls
    .filter((c) => c.path === "/api/audit-log")
    .map((c) => Object.fromEntries(new URLSearchParams(c.search)));

function start(path: string, answer: object) {
  const calls = mockApi({
    "GET /api/me": ADMIN,
    [`GET /api/cats/${MY_CAT.id}`]: MY_CAT,
    "GET /api/audit-log": answer,
  });
  renderApp(path);
  return calls;
}

test("says who changed what and leads there", async () => {
  const person = { ...ENTRY, id: "p", entity: "user", entity_id: "n", entity_name: "Nikos" };
  const entries = [
    ENTRY,
    { ...person, action: "deactivate", changes: { active: [true, false] } },
    { ...ENTRY, id: "d", entity_name: null, entity_exists: false },
  ];
  start("/admin/history", entries);
  const cat = await screen.findByRole("link", { name: "Eleni hat Luna geändert" });
  expect(cat).toHaveAttribute("href", `/my/cats/${MY_CAT.id}`);
  expect(screen.getAllByText("Mag Hunde: ja (vorher: nein)")).toHaveLength(2);
  expect(screen.getAllByText(/^11. Dezember 2026/)).toHaveLength(3);
  expect(screen.getByRole("link", { name: /Nikos/ })).toHaveAttribute("href", "/admin/people/n");
  expect(screen.getByText(/eine gelöschte Katze/).closest("a")).toBeNull();
});

test("the old version of a long text is one tap away", async () => {
  start("/admin/history", [{ ...ENTRY, changes: { description: ["Alter Text.", "Neuer Text."] } }]);
  expect(await screen.findByText("vorher: Alter Text.")).not.toBeVisible();
  await userEvent.click(screen.getByText("Geschichte: Neuer Text."));
  expect(screen.getByText("vorher: Alter Text.")).toBeVisible();
});

test("more on demand", async () => {
  const calls = start("/admin/history", (call: Call) =>
    call.search.includes("before") ? many(3, 50) : many(50),
  );
  await userEvent.click(await screen.findByRole("button", { name: "Mehr anzeigen" }));
  await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(53));
  expect(screen.queryByRole("button", { name: "Mehr anzeigen" })).toBeNull();
  expect(searches(calls)).toEqual([{ limit: "50" }, { limit: "50", before: "e49" }]);
});

test("a cat's own history", async () => {
  const calls = start(`/admin/cats/${MY_CAT.id}/history`, [ENTRY]);
  expect(await screen.findByRole("heading", { name: "Verlauf von Luna" })).toBeVisible();
  expect(await screen.findByText("Eleni hat Luna geändert")).toBeVisible();
  expect(screen.queryByRole("link", { name: /geändert/ })).toBeNull();
  expect(searches(calls)).toEqual([{ limit: "50", entity: "cat", entity_id: MY_CAT.id }]);
});

test("nothing yet", async () => {
  start("/admin/history", []);
  expect(await screen.findByText("Noch keine Änderungen.")).toBeVisible();
});
