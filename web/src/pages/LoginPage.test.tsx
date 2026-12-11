import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import i18n from "../i18n";
import { ME } from "../test/data";
import { mockApi, renderApp } from "../test/utils";

async function enterEmail() {
  await userEvent.type(await screen.findByLabelText("E-Mail-Adresse"), "kim@example.org");
  await userEvent.click(screen.getByRole("button", { name: "Code schicken" }));
}

test("logs in with a code and goes where the visitor wanted to go", async () => {
  let loggedIn = false;
  const calls = mockApi({
    "POST /api/auth/request-code": [202, {}],
    "POST /api/auth/verify-code": () => {
      loggedIn = true;
      return ME;
    },
    "GET /api/me": () => (loggedIn ? { ...ME, language: "en" } : 401),
    "GET /api/gallery": [],
  });
  renderApp("/login?next=%2F%3Fsex%3Dmale");
  await enterEmail();
  expect(await screen.findByText(/Wenn kim@example.org E-Mails empfangen kann/)).toBeVisible();
  await userEvent.type(screen.getByLabelText("Code aus der E-Mail"), "123456");
  await userEvent.click(screen.getByRole("button", { name: "Anmelden" }));

  // The user's stored language wins.
  expect(await screen.findByRole("heading", { name: "Matching cats" })).toBeVisible();
  expect(i18n.language).toBe("en");
  expect(calls.find((c) => c.path.endsWith("verify-code"))?.body).toEqual({
    email: "kim@example.org",
    code: "123456",
    language: "de",
  });
});

test("explains a wrong code", async () => {
  mockApi({ "POST /api/auth/request-code": [202, {}], "POST /api/auth/verify-code": 400 });
  renderApp("/login");
  await enterEmail();
  await userEvent.type(await screen.findByLabelText("Code aus der E-Mail"), "000000");
  await userEvent.click(screen.getByRole("button", { name: "Anmelden" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("stimmt nicht oder ist abgelaufen");
});

test("explains too many attempts, and the address can be changed", async () => {
  let tooMany = true;
  mockApi({ "POST /api/auth/request-code": () => (tooMany ? 429 : [202, {}]) });
  renderApp("/login");
  await enterEmail();
  expect(await screen.findByRole("alert")).toHaveTextContent("Warte 15 Minuten");

  tooMany = false;
  await userEvent.click(screen.getByRole("button", { name: "Code schicken" }));
  await userEvent.click(await screen.findByRole("button", { name: "Andere E-Mail-Adresse" }));
  expect(screen.getByLabelText("E-Mail-Adresse")).toHaveValue("kim@example.org");
});
