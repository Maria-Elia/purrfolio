import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { ME } from "./test/data";
import { mockApi, renderApp } from "./test/utils";

test("an unknown address says so and leads to the cats", async () => {
  mockApi();
  renderApp("/nope");
  expect(screen.getByRole("heading", { name: "Hier ist nichts" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Alle Katzen ansehen" })).toHaveAttribute("href", "/");
});

test("the footer shows the organization and its legal links", async () => {
  mockApi();
  renderApp("/nope");
  expect(await screen.findByText("Test Rescue")).toBeVisible();
  expect(screen.getByRole("link", { name: "Impressum" })).toHaveAttribute(
    "href",
    "https://rescue.example/impressum",
  );
  expect(screen.getByRole("link", { name: "Datenschutz" })).toHaveAttribute("href", "/datenschutz");
  expect(screen.getByRole("link", { name: "Quellcode" })).toHaveAttribute(
    "href",
    "https://github.com/example/purrfolio",
  );
});

test("visitors can log in, users get their questions and account", async () => {
  mockApi();
  const { unmount } = renderApp("/nope");
  expect(await screen.findByRole("link", { name: "Anmelden" })).toBeVisible();
  unmount();

  mockApi({ "GET /api/me": ME });
  renderApp("/nope");
  expect(await screen.findByRole("link", { name: "Fragen" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Konto" })).toBeVisible();
});

test("switching the language stays after a reload, and is saved for users", async () => {
  const calls = mockApi({ "GET /api/me": ME, "PATCH /api/me": { ...ME, language: "en" } });
  renderApp("/nope");
  await screen.findByRole("link", { name: "Konto" });

  await userEvent.click(screen.getByRole("button", { name: "English" }));

  expect(screen.getByRole("heading", { name: "Nothing here" })).toBeVisible();
  expect(localStorage.getItem("lang")).toBe("en");
  expect(document.documentElement.lang).toBe("en");
  expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ language: "en" });
});
