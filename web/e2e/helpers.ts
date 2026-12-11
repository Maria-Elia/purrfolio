import { readFileSync } from "node:fs";
import { expect, type APIRequestContext, type Page } from "@playwright/test";

const ORIGIN = "http://localhost:5174";

/** All login codes for this address so far. The API writes its emails to a file. */
function codesFor(email: string): string[] {
  const log = readFileSync("../data/e2e/mail.log", "utf-8");
  const subjects = log.split("\n").filter((line) => line.includes(`EMAIL to ${email} |`));
  return subjects.flatMap((line) => /\b\d{6}\b/.exec(line) ?? []);
}

/** Runs something that sends a login code, and waits for the code. */
async function newCode(email: string, request: () => Promise<unknown>): Promise<string> {
  const before = codesFor(email).length;
  await request();
  await expect.poll(() => codesFor(email).length).toBeGreaterThan(before);
  return codesFor(email).at(-1)!;
}

/** Fills in the login form that is on the page. */
export async function logIn(page: Page, email: string) {
  await page.getByLabel("E-Mail-Adresse").fill(email);
  const code = await newCode(email, () =>
    page.getByRole("button", { name: "Code schicken" }).click(),
  );
  await page.getByLabel("Code aus der E-Mail").fill(code);
  await page.getByRole("button", { name: "Anmelden" }).click();
}

/** The operator invites a rescuer. There is no page for that yet (plan 7). */
export async function inviteRescuer(request: APIRequestContext, email: string, name: string) {
  const post = async (path: string, data: object) => {
    const response = await request.post(path, { data, headers: { Origin: ORIGIN } });
    expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
  };
  const operator = "operator@example.org";
  const code = await newCode(operator, () =>
    post("/api/auth/request-code", { email: operator, language: "de" }),
  );
  await post("/api/auth/verify-code", { email: operator, code, language: "de" });
  await post("/api/users/invite", { email, name, role: "rescuer", language: "de" });
}

/** Answers one question on a cat's page. */
export async function answer(page: Page, row: string | RegExp, fill: () => Promise<unknown>) {
  await page.getByRole("button", { name: row }).click();
  await fill();
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
}

/** The two facts that, with a name and a picture, make a cat public. */
export async function answerRequired(page: Page) {
  await answer(page, "Geschlecht", () => page.getByLabel("weiblich").check());
  await answer(page, "Geboren", async () => {
    await page.getByLabel("Wie viele?").fill("5");
  });
}
