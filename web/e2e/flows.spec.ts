import { expect, test, type Page } from "@playwright/test";
import { answerRequired, inviteRescuer, logIn } from "./helpers";

// One story, told in order: the later tests need what the earlier ones made.
test.describe.configure({ mode: "serial" });

const ANNA = "anna@example.org";
/** tusd, not the app's own src/uploads. */
const UPLOADS = /^http:\/\/localhost:5174\/uploads\//;
let rescuer: Page;

test.beforeAll(async ({ browser, playwright }) => {
  const operator = await playwright.request.newContext({ baseURL: "http://localhost:5174" });
  await inviteRescuer(operator, ANNA, "Anna");
  await operator.dispose();
  rescuer = await (await browser.newContext()).newPage();
  await rescuer.goto("/my/cats");
  await logIn(rescuer, ANNA);
  await expect(rescuer.getByRole("heading", { name: "Meine Katzen" })).toBeVisible();
});

test.afterAll(() => rescuer?.context().close());

test("a new cat with a photo appears in the gallery", async ({ page }) => {
  await rescuer.getByRole("link", { name: "Neue Katze" }).click();
  await rescuer.getByLabel("Name").fill("Luna");
  await rescuer.getByLabel("Foto oder Video").setInputFiles("e2e/files/cat.jpg");
  await rescuer.getByRole("button", { name: "Katze anlegen" }).click();
  await expect(rescuer.getByRole("heading", { name: "Luna" })).toBeVisible();
  await expect(rescuer.getByText("Noch nicht öffentlich")).toBeVisible();

  await answerRequired(rescuer);
  await expect(rescuer.getByText("Öffentlich, sofort zu haben")).toBeVisible();

  await page.goto("/");
  await page.getByRole("link", { name: /Luna/ }).click();
  await expect(page.getByRole("heading", { name: "Luna" })).toBeVisible();
  const photo = page.getByRole("img", { name: "Foto von Luna" }).first();
  await expect
    .poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
});

test("a drawn cat does without a photo", async ({ page }) => {
  await rescuer.goto("/my/cats/new");
  await rescuer.getByLabel("Name").fill("Maya");
  await rescuer.getByText("Noch kein Foto? Such").click();
  await rescuer.getByText("tricolor").click();
  await rescuer.getByRole("button", { name: "Katze anlegen" }).click();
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
  await rescuer.getByRole("link", { name: /Luna.*wartet auf Antwort/ }).click();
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
  await rescuer.getByRole("button", { name: "Was ist passiert?" }).click();
  await rescuer.getByLabel("Luna hat ein Zuhause gefunden").check();
  await rescuer.getByRole("button", { name: "Weiter" }).click();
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
