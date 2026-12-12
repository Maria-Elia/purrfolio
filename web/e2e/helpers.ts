import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";

/** All login codes for this address so far. The API writes its emails to a file. */
export function codesFor(email: string): string[] {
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

/** Logs in as the operator, who exists from the start. */
export async function logInAsOperator(page: Page) {
  await page.goto("/admin");
  await logIn(page, "operator@example.org");
  await expect(page.getByRole("heading", { name: "Admin" })).toBeVisible();
}

export async function inviteRescuer(operator: Page, email: string, name: string) {
  await operator.goto("/admin/team");
  await operator.getByRole("link", { name: "Einladen" }).click();
  await operator.getByLabel("Name").fill(name);
  await operator.getByLabel("E-Mail-Adresse").fill(email);
  await operator.getByRole("button", { name: "Einladung schicken" }).click();
  await expect(operator.getByText(`${name} ist eingeladen.`)).toBeVisible();
}

/** Whether new cats wait for an admin. */
export async function setReview(operator: Page, review: boolean) {
  const mode = review ? "erst nach Freigabe" : "sofort in der Galerie";
  await operator.goto("/admin/settings");
  await answer(operator, /^Neue Katzen/, () => operator.getByLabel(mode).check());
  await expect(operator.getByRole("button", { name: /^Neue Katzen/ })).toContainText(mode);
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

/** Collects what the Content-Security-Policy blocks on `page` (the app runs under it in
 * these tests, see vite.config.ts). Chrome reports it as a console error. */
export function watchPolicy(page: Page, refused: string[]) {
  page.on("console", (message) => {
    if (message.type() === "error" && /Content Security Policy/i.test(message.text())) {
      refused.push(message.text());
    }
  });
}
