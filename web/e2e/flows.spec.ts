import { expect, test, type Page } from "@playwright/test";
import {
  answerRequired,
  codesFor,
  inviteRescuer,
  logIn,
  logInAsOperator,
  setReview,
  watchPolicy,
} from "./helpers";

// One story, told in order: the later tests need what the earlier ones made.
test.describe.configure({ mode: "serial" });

const ANNA = "anna@example.org";
/** tusd, not the app's own src/uploads. */
const UPLOADS = /^http:\/\/localhost:5174\/uploads\//;
let operator: Page;
let rescuer: Page;
/** What the Content-Security-Policy refused, on any page of the story. */
const refused: string[] = [];

test.beforeEach(({ page }) => watchPolicy(page, refused));
test.afterEach(() => expect(refused).toEqual([]));

test.beforeAll(async ({ browser }) => {
  operator = await (await browser.newContext()).newPage();
  watchPolicy(operator, refused);
  await logInAsOperator(operator);
  await inviteRescuer(operator, ANNA, "Anna");
  rescuer = await (await browser.newContext()).newPage();
  watchPolicy(rescuer, refused);
  await rescuer.goto("/my/cats");
  await logIn(rescuer, ANNA);
  await expect(rescuer.getByRole("heading", { name: "Meine Katzen" })).toBeVisible();
});

test.afterAll(async () => {
  await rescuer?.context().close();
  await operator?.context().close();
});

test("a new cat with a photo appears in the gallery", async ({ page }) => {
  await rescuer.getByRole("link", { name: "Neue Katze" }).click();
  await rescuer.getByLabel("Name").fill("Luna");
  await rescuer.getByLabel("Foto oder Video").setInputFiles("e2e/files/cat.jpg");
  await rescuer.getByRole("button", { name: "Katze anlegen" }).click();
  await expect(rescuer.getByRole("heading", { name: "Luna" })).toBeVisible();
  await expect(rescuer.getByText("Noch nicht öffentlich")).toBeVisible();
  // The photo turns up by itself, without saving anything else.
  const tile = rescuer.locator("img[src^='/media/']").first();
  await expect(tile).toBeAttached({ timeout: 30_000 });

  await answerRequired(rescuer);
  await expect(rescuer.getByText("Öffentlich, sofort zu haben")).toBeVisible();

  await page.goto("/");
  await page.getByRole("link", { name: /Luna/ }).click();
  await expect(page.getByRole("heading", { name: "Luna" })).toBeVisible();
  const photo = page.getByRole("button", { name: "Foto von Luna groß zeigen" }).first();
  await expect
    .poll(() => photo.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  // Whole and large, and the back gesture closes it without leaving Luna.
  await photo.click();
  const viewer = page.getByRole("dialog", { name: "Fotos von Luna" });
  await expect(viewer.getByRole("img", { name: "Foto von Luna" })).toBeVisible();
  await page.goBack();
  await expect(viewer).toBeHidden();
  await expect(page.getByRole("heading", { name: "Luna" })).toBeVisible();
});

test("a drawn cat does without a photo", async ({ page }) => {
  await rescuer.goto("/my/cats");
  await rescuer.getByRole("link", { name: "Neue Katze" }).click();
  await rescuer.getByLabel("Name").fill("Maya");
  // The back gesture with something filled in asks first, and staying keeps the words.
  await rescuer.goBack();
  const ask = rescuer.getByRole("dialog", { name: "Katze verwerfen?" });
  await ask.getByRole("button", { name: "Weiter bearbeiten" }).click();
  await expect(ask).toBeHidden();
  await expect(rescuer.getByLabel("Name")).toHaveValue("Maya");
  // A link in the navigation asks the same.
  await rescuer.getByRole("link", { name: "Start" }).click();
  await ask.getByRole("button", { name: "Weiter bearbeiten" }).click();
  await expect(ask).toBeHidden();
  await expect(rescuer.getByLabel("Name")).toHaveValue("Maya");
  await rescuer.getByText("Noch kein Foto? Such").click();
  await rescuer.getByText("tricolor").click();
  await rescuer.getByRole("button", { name: "Katze anlegen" }).click();
  await expect(rescuer.getByRole("heading", { name: "Maya" })).toBeVisible();
  // Saved: back leads to the list, not to the form again.
  await rescuer.goBack();
  await expect(rescuer.getByRole("heading", { name: "Meine Katzen" })).toBeVisible();
  await rescuer.goForward();
  await expect(rescuer.getByRole("heading", { name: "Maya" })).toBeVisible();
  await answerRequired(rescuer);
  await expect(rescuer.getByText("Öffentlich, sofort zu haben")).toBeVisible();

  await page.goto("/");
  await expect(page.getByRole("link", { name: /Maya/ })).toBeVisible();
});

test("an adopter asks and gets an answer", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: /Luna/ }).click();
  await page.getByRole("link", { name: "Frag nach Luna" }).click();
  await page.getByLabel("Deine Frage").fill("Mag Luna Kinder?");
  await page.getByRole("button", { name: "Frage abschicken" }).click();
  await logIn(page, "kim@example.org");
  await page.getByLabel("Dein Name").fill("Kim");
  await page.getByRole("button", { name: "Frage abschicken" }).click();
  await expect(page.getByText("Mag Luna Kinder?")).toBeVisible();

  await rescuer.goto("/threads");
  await rescuer.getByRole("link", { name: /Luna.*Wartet seit/ }).click();
  await rescuer.getByLabel("Deine Nachricht").fill("Ja, sehr gern.");
  await rescuer.getByRole("button", { name: "Abschicken" }).click();
  await expect(rescuer.getByText("Ja, sehr gern.")).toBeVisible();

  await page.reload();
  await expect(page.getByText("Ja, sehr gern.")).toBeVisible();
});

test("an upload goes on where the connection broke, even after a restart", async () => {
  await rescuer.goto("/my/cats");
  await rescuer.getByRole("link", { name: /Maya/ }).click();

  // The connection breaks after the first 5 MB. (The server can't read this video later on.
  // That doesn't matter here: this is about the way there.)
  let connected = true;
  const offsets: string[] = [];
  await rescuer.route(UPLOADS, async (route) => {
    const request = route.request();
    if (request.method() === "PATCH") {
      const offset = request.headers()["upload-offset"]!;
      if (connected) offsets.push(offset);
      if (offsets.length === 2) connected = false;
    }
    if (!connected) return route.abort("internetdisconnected");
    await route.continue();
  });
  await rescuer.getByLabel("Foto oder Video").setInputFiles({
    name: "maya.mp4",
    mimeType: "video/mp4",
    buffer: Buffer.alloc(12 * 1024 * 1024),
  });
  await expect.poll(() => connected).toBe(false);
  await rescuer.reload();
  await expect(rescuer.getByText(/^(Wartet|\d+ %)/)).toBeVisible();

  offsets.length = 0;
  await rescuer.unrouteAll({ behavior: "ignoreErrors" });
  await rescuer.route(UPLOADS, async (route) => {
    const offset = route.request().headers()["upload-offset"];
    if (offset) offsets.push(offset);
    await route.continue();
  });
  await rescuer.reload();
  await expect(rescuer.getByRole("button", { name: /^Video/ })).toBeVisible();
  expect(Number(offsets[0])).toBeGreaterThanOrEqual(5 * 1024 * 1024);
  await rescuer.unrouteAll({ behavior: "ignoreErrors" });
});

test("an adopted cat leaves the gallery and is in the archive", async ({ page }) => {
  await rescuer.goto("/my/cats");
  await rescuer.getByRole("link", { name: /Luna/ }).click();
  await rescuer.getByRole("button", { name: "Katze entfernen" }).click();
  await rescuer.getByRole("button", { name: "Luna hat ein Zuhause gefunden" }).click();
  await rescuer.getByRole("button", { name: "Ins Archiv" }).click();
  await expect(rescuer.getByRole("heading", { name: "Meine Katzen" })).toBeVisible();
  await expect(rescuer.getByRole("link", { name: /Maya/ })).toBeVisible();
  await expect(rescuer.getByRole("link", { name: /Luna/ })).toHaveCount(0);

  await rescuer.getByRole("link", { name: "Archiv" }).click();
  await expect(rescuer.getByRole("link", { name: /Luna.*Zuhause gefunden/ })).toBeVisible();

  await page.goto("/");
  await expect(page.getByRole("link", { name: /Maya/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Luna/ })).toHaveCount(0);
});

test("in review mode a new cat waits for an admin", async ({ page }) => {
  await setReview(operator, true);
  await rescuer.goto("/my/cats/new");
  await rescuer.getByLabel("Name").fill("Filou");
  await rescuer.getByText("Noch kein Foto? Such").click();
  await rescuer.getByText("tricolor").click();
  await rescuer.getByRole("button", { name: "Katze anlegen" }).click();
  await expect(rescuer.getByRole("heading", { name: "Filou" })).toBeVisible();
  await answerRequired(rescuer);
  await expect(rescuer.getByText("Wartet auf Freigabe")).toBeVisible();

  await page.goto("/");
  await expect(page.getByRole("link", { name: /Maya/ })).toBeVisible(); // was public before
  await expect(page.getByRole("link", { name: /Filou/ })).toHaveCount(0);

  await operator.goto("/admin");
  await operator.getByRole("link", { name: "Eine Katze wartet auf Freigabe" }).click();
  await operator.getByRole("link", { name: /Filou/ }).click();
  await operator.getByRole("button", { name: "Freigeben" }).click();
  await expect(operator.getByText("Öffentlich, sofort zu haben")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("link", { name: /Filou/ })).toBeVisible();
  await setReview(operator, false);
});

test("an admin brings an adopted cat back", async ({ page }) => {
  await operator.goto("/my/cats/archive");
  await operator.getByRole("link", { name: /Luna/ }).click();
  await operator.getByRole("button", { name: "Zurückholen" }).click();
  const sheet = operator.getByRole("dialog");
  await sheet.getByRole("button", { name: "Zurückholen" }).click();
  await expect(operator.getByText("Öffentlich, sofort zu haben")).toBeVisible();

  await page.goto("/");
  await expect(page.getByRole("link", { name: /Luna/ })).toBeVisible();

  await operator.getByText("Verein", { exact: true }).click();
  await operator.getByRole("link", { name: /^Verlauf/ }).click();
  await expect(operator.getByRole("heading", { name: "Verlauf von Luna" })).toBeVisible();
  await expect(operator.getByText(/hat Luna zurückgeholt/)).toBeVisible();
  await expect(operator.getByText("Anna hat Luna angelegt")).toBeVisible();
});

test("without access a rescuer is logged out and stays out", async () => {
  await operator.goto("/admin/team");
  await operator.getByRole("link", { name: /^Anna/ }).click();
  await operator.getByRole("button", { name: "Zugang sperren" }).click();
  const sheet = operator.getByRole("dialog");
  await sheet.getByRole("button", { name: "Zugang sperren" }).click();
  await expect(operator.getByRole("button", { name: "Zugang wieder geben" })).toBeVisible();

  await rescuer.goto("/my/cats");
  await expect(rescuer.getByRole("heading", { name: "Anmelden" })).toBeVisible();
  const codes = codesFor(ANNA).length;
  await rescuer.getByLabel("E-Mail-Adresse").fill(ANNA);
  await rescuer.getByRole("button", { name: "Code schicken" }).click();
  await rescuer.getByLabel("Code aus der E-Mail").fill("000000");
  await rescuer.getByRole("button", { name: "Anmelden" }).click();
  await expect(rescuer.getByRole("alert")).toBeVisible();
  expect(codesFor(ANNA)).toHaveLength(codes); // the page doesn't say so, but no code was sent
});
