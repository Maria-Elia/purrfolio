import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { leave } from "../lib/leave";
import { ME } from "../test/data";
import { mockApi, renderApp } from "../test/utils";

vi.mock("../lib/leave", () => ({ leave: vi.fn() }));
beforeEach(() => vi.mocked(leave).mockClear());

test("adopters see when their account expires, and no notification settings", async () => {
  mockApi({ "GET /api/me": ME });
  renderApp("/account");
  expect(await screen.findByText(/löschen wir dein Konto am 11\. März 2027/)).toBeVisible();
  expect(screen.getByText(/kim@example\.org/)).toBeVisible();
  expect(screen.queryByLabelText("E-Mails über Fragen")).toBeNull();
});

test("saves the name", async () => {
  const calls = mockApi({ "GET /api/me": ME, "PATCH /api/me": { ...ME, name: "Kim K." } });
  renderApp("/account");
  const field = await screen.findByLabelText("Dein Name");
  await userEvent.clear(field);
  await userEvent.type(field, "Kim K.");
  await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
  expect(await screen.findByText("Gespeichert.")).toBeVisible();
  expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ name: "Kim K." });
});

test("admins choose their emails and can't delete their account", async () => {
  const admin = { ...ME, role: "admin", expires_at: null };
  const calls = mockApi({
    "GET /api/me": admin,
    "PATCH /api/me": { ...admin, notify_mode: "off" },
  });
  renderApp("/account");
  await userEvent.selectOptions(await screen.findByLabelText("E-Mails über Fragen"), "keine");
  await expect
    .poll(() => calls.find((c) => c.method === "PATCH")?.body)
    .toEqual({
      notify_mode: "off",
    });
  expect(screen.queryByRole("button", { name: "Konto löschen" })).toBeNull();
});

test("offers the data as a download", async () => {
  mockApi({ "GET /api/me": ME });
  renderApp("/account");
  const link = await screen.findByRole("link", { name: "Daten herunterladen" });
  expect(link).toHaveAttribute("href", "/api/me/export");
  expect(link).toHaveAttribute("download");
});

test("logs out", async () => {
  mockApi({ "GET /api/me": ME, "POST /api/auth/logout": 204 });
  renderApp("/account");
  await userEvent.click(await screen.findByRole("button", { name: "Abmelden" }));
  await expect.poll(() => vi.mocked(leave).mock.calls.length).toBe(1);
});

test("deletes the account only after a second confirmation", async () => {
  const calls = mockApi({ "GET /api/me": ME, "DELETE /api/me": 204 });
  renderApp("/account");
  await userEvent.click(await screen.findByRole("button", { name: "Konto löschen" }));
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("Deine Fragen und alle Antworten");
  await userEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
  expect(calls.some((c) => c.method === "DELETE")).toBe(false);

  await userEvent.click(screen.getByRole("button", { name: "Konto löschen" }));
  const confirm = screen.getAllByRole("button", { name: "Konto löschen" }).at(-1)!;
  await userEvent.click(confirm);
  await expect.poll(() => vi.mocked(leave).mock.calls.length).toBe(1);
  expect(calls.some((c) => c.method === "DELETE")).toBe(true);
});
