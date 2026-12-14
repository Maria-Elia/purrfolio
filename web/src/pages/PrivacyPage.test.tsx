import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { SETTINGS } from "../test/data";
import { mockApi, renderApp } from "../test/utils";

const heading = (name: RegExp) => screen.findByRole("heading", { level: 2, name });

test("names the controller and how to reach them", async () => {
  mockApi({ "GET /api/me": 401 });
  renderApp("/datenschutz");
  // A soft hyphen lets the long word break on small phones.
  expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(
    "Datenschutz\u00aderklärung",
  );
  expect(document.title).toBe("Datenschutzerklärung | Purrfolio");
  expect(await heading(/^1\. Verantwortlicher$/)).toBeVisible();
  expect(screen.getByText("Test Rescue", { selector: "address" })).toHaveTextContent(
    "Test RescueHauptstr. 112345 MusterstadtE-Mail: datenschutz@rescue.example",
  );
  for (const link of screen.getAllByRole("link", { name: "datenschutz@rescue.example" })) {
    expect(link).toHaveAttribute("href", "mailto:datenschutz@rescue.example");
  }
  expect(screen.getAllByRole("link", { name: "Impressum" })[0]).toHaveAttribute(
    "href",
    "https://rescue.example/impressum",
  );
});

test("gives purpose and legal basis for each processing, numbered in order", async () => {
  mockApi({ "GET /api/me": 401 });
  renderApp("/datenschutz");
  await heading(/Verantwortlicher/);
  const titles = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
  expect(titles).toEqual([
    "1. Verantwortlicher",
    "2. Bereitstellung der App und Server-Logfiles",
    "3. Anmeldung und Benutzerkonto",
    "4. Anfragen zu einzelnen Katzen",
    "5. Konten von Tierschützer:innen und Administrator:innen",
    "6. E-Mail-Versand",
    "7. Fotos und Videos",
    "8. Cookies und Speicherung im Endgerät",
    "9. Empfänger und Auftragsverarbeiter",
    "10. Speicherdauer",
    "11. Ihre Rechte",
    "12. Widerspruchsrecht nach Art. 21 DSGVO",
    "13. Pflicht zur Bereitstellung und automatisierte Entscheidungen",
    "14. SSL- bzw. TLS-Verschlüsselung",
  ]);
  expect(screen.getByText(/Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO, da/)).toBeVisible();
  expect(screen.getByText(/§ 25 Abs. 2 Nr. 2 TDDDG/)).toBeVisible();
});

test("lists the processors and the facts of this installation", async () => {
  mockApi({
    "GET /api/me": 401,
    "GET /api/settings/public": { ...SETTINGS, adopter_retention_days: 60, session_days: 30 },
  });
  renderApp("/datenschutz");
  const list = (await screen.findByText(/in unserem Auftrag/)).nextElementSibling as HTMLElement;
  expect(
    within(list)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual(SETTINGS.processors);
  expect(screen.getByText(/60 Tage nach der letzten Aktivität/)).toBeVisible();
  expect(screen.getByText(/höchstens 30 Tage/)).toBeVisible();
  expect(screen.queryByText(/DeepL/)).toBeNull();
});

test("adds translation only while texts go to DeepL", async () => {
  mockApi({ "GET /api/me": 401, "GET /api/settings/public": { ...SETTINGS, translates: true } });
  renderApp("/datenschutz");
  expect(await heading(/^8\. Automatische Übersetzung$/)).toBeVisible();
  expect(screen.getByText(/DeepL SE, Maarweg 165, 50825 Köln/)).toBeVisible();
});

test("names Microsoft, its EU processing and the DPF while texts go to Microsoft", async () => {
  mockApi({
    "GET /api/me": 401,
    "GET /api/settings/public": { ...SETTINGS, translates: true, translator: "microsoft" },
  });
  renderApp("/datenschutz");
  expect(await heading(/^8\. Automatische Übersetzung$/)).toBeVisible();
  const text = screen.getByText(/Microsoft Ireland Operations Limited/);
  expect(text).toHaveTextContent(/Europäischen Union/);
  expect(text).toHaveTextContent(/Data Privacy Framework/);
  expect(screen.queryByText(/DeepL/)).toBeNull();
});

test("says that no third-party content is used while statistics are off", async () => {
  mockApi({ "GET /api/me": 401 });
  renderApp("/datenschutz");
  expect(
    await screen.findByText(/Inhalte von Drittanbietern werden nicht eingesetzt/),
  ).toBeVisible();
});

test("names the statistics script as the one exception, loaded only with consent", async () => {
  mockApi({
    "GET /api/me": 401,
    "GET /api/settings/public": {
      ...SETTINGS,
      analytics: {
        provider: "goatcounter",
        script_url: "https://gc.zgo.at/count.js",
        site_id: "https://purrfolio.goatcounter.com/count",
      },
    },
  });
  renderApp("/datenschutz");
  expect(await screen.findByText(/nur nach Ihrer Einwilligung geladen/)).toBeVisible();
  expect(screen.queryByText(/Inhalte von Drittanbietern werden nicht eingesetzt/)).toBeNull();
});

test("links the website's own privacy policy and says when it was written", async () => {
  mockApi({ "GET /api/me": 401 });
  renderApp("/datenschutz");
  expect(
    await screen.findByRole("link", { name: "Zur Datenschutzerklärung der Website" }),
  ).toHaveAttribute("href", "https://rescue.example/datenschutz");
  expect(screen.getByText(/^Stand: /)).toBeVisible();
});
