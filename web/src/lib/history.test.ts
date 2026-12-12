import { expect, test } from "vitest";
import type { AuditEntry } from "../api/client";
import i18n, { setLanguage } from "../i18n";
import { historyLine, SENTENCES } from "./history";

const ENTRY: AuditEntry = {
  id: "1",
  actor_id: "a",
  actor_name: "Anna",
  entity: "cat",
  entity_id: "c",
  entity_name: "Luna",
  entity_exists: true,
  action: "update",
  changes: {},
  created_at: "2026-12-11T14:05:00Z",
};
const line = (entry: Partial<AuditEntry>) => historyLine(i18n.t, { ...ENTRY, ...entry });
/** "Label: now (before)" */
const details = (entry: Partial<AuditEntry>) =>
  line(entry).details.map(
    ({ label, now, before }) => `${label}: ${now}${before === null ? "" : ` (${before})`}`,
  );

const CODE = Object.values(
  import.meta.glob<string>("../../../api/src/purrfolio/**/*.py", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
).join("\n");

test("there is a sentence for everything the API writes down", () => {
  const found = [
    ...CODE.matchAll(/action="(\w+)"/g),
    ...CODE.matchAll(/_finish\(db, cat, actor, "(\w+)"/g),
    ...CODE.matchAll(/action="(?:\w+)" if \w+ else "(\w+)"/g),
  ].map((match) => match[1]!);
  const known = Object.keys(SENTENCES).map((key) => key.split(".")[1]!);
  expect(new Set(found)).toEqual(new Set(known));
});

test.each(["de", "en"] as const)("every sentence is complete in %s", (language) => {
  setLanguage(language);
  for (const key of Object.keys(SENTENCES)) {
    const [entity, action] = key.split(".") as [string, string];
    const { text } = line({ entity, action });
    expect(text).not.toMatch(/history\.|\{\{/);
    expect(text).toMatch(/Anna|Luna/);
  }
});

test.each([
  ["cat", "update", "Anna hat Luna geändert"],
  ["cat", "restore", "Anna hat Luna zurückgeholt"],
  ["user", "deactivate", "Anna hat den Zugang von Luna gesperrt"],
  ["setting", "update", "Anna hat eine Einstellung geändert"],
  ["cat", "something_new", "Änderung von Anna"],
])("%s %s", (entity, action, text) => {
  expect(line({ entity, action }).text).toBe(text);
});

test("photos and videos are told apart", () => {
  const media = (kind: string) => ({ media: [null, { id: "m", kind }] });
  expect(line({ action: "add_media", changes: media("photo") }).text).toMatch(/Foto/);
  expect(line({ action: "add_media", changes: media("video") }).text).toMatch(/Video/);
});

test("who and what may be gone", () => {
  expect(line({ actor_id: null, actor_name: null }).text).toMatch(/^Jemand ohne Konto hat/);
  const gone = { entity_name: null, entity_exists: false };
  expect(line(gone).text).toBe("Anna hat eine gelöschte Katze geändert");
  expect(line({ ...gone, action: "delete", changes: { name: ["Maya", null] } }).text).toMatch(
    /Maya/,
  );
  expect(line({ entity_name: null }).text).toBe("Anna hat eine Katze ohne Namen geändert");
  expect(line({ ...gone, entity: "user", action: "deactivate" }).text).toMatch(
    /einem gelöschten Konto/,
  );
});

test("values are shown in words", () => {
  const changes = {
    good_with_dogs: ["unknown", "yes"],
    good_with_cats: ["yes", "unknown"],
    microchip: [null, true],
    keep_hidden: [false, true],
    energy: [1, 5],
    fiv: ["not_tested", "negative"],
    fiv_tested_at: [null, "2026-11-02"],
    status: ["available", "reserved"],
    color: ["rot", null],
    drawing: [null, "tabby"],
    travel_ready_date: [null, "2027-01-15"],
  };
  expect(details({ changes })).toEqual([
    "Mag Hunde: ja",
    "Mag Katzen: weiß ich noch nicht (ja)",
    "Mikrochip: ja",
    "Galerie: nein, verstecken (ja, zeigen)",
    "Energie: sehr aktiv (sehr ruhig)",
    "FIV: negativ",
    "FIV getestet am: 2. November 2026",
    "Vermittlung: reserviert (sofort zu haben)",
    "Farbe: leer (rot)",
    "Zeichnung: getigert",
    "Reisebereit ab: 15. Januar 2027",
  ]);
});

test("birth dates keep their precision, which isn't shown on its own", () => {
  expect(
    details({
      changes: {
        birth_date: ["2026-03-01", "2026-03-12"],
        birth_date_precision: ["month", "day"],
      },
    }),
  ).toEqual(["Geboren: 12. März 2026 (März 2026)"]);
  expect(details({ changes: { birth_date: ["2026-03-01", "2026-04-01"] } })).toEqual([
    "Geboren: April 2026 (März 2026)",
  ]);
});

test("a text comes with its old version, but without its language", () => {
  const changes = { description: ["Alt.", "Neu."], description_lang: ["de", "en"] };
  expect(line({ changes }).details).toEqual([
    { label: "Geschichte", now: "Neu.", before: "Alt.", long: true },
  ]);
});

test("adoption, vaccinations, people and settings", () => {
  const adopt = {
    status: ["available", "adopted"],
    adopted_at: [null, "2026-11-02"],
    adoption_details: [null, "Bei Familie M."],
    archived_at: [null, "2026-11-02T10:00:00Z"],
  };
  expect(details({ action: "adopt", changes: adopt })).toEqual([
    "Zuhause gefunden am: 2. November 2026",
    "Notizen zur Vermittlung: Bei Familie M.",
  ]);
  const vaccination = { vaccination: [null, "Rabies 2026-10-01"] };
  expect(details({ action: "add_vaccination", changes: vaccination })).toEqual([
    "Impfung: Tollwut (1. Oktober 2026)",
  ]);
  expect(details({ action: "reassign", changes: { rescuer_id: [null, "Nikos"] } })).toEqual([
    "Retter:in: Nikos",
  ]);
  const role = { role: ["rescuer", "admin"] };
  expect(details({ entity: "user", action: "change_role", changes: role })).toEqual([
    "Rolle: Admin (Retter:in)",
  ]);
  const pin = { expiry_pinned_at: ["2027-03-01T00:00:00+00:00", null] };
  expect(details({ entity: "user", action: "pin_expiry", changes: pin })).toEqual([
    "Konto wird gelöscht am: automatisch (1. März 2027)",
  ]);
  const mode = { publish_mode: ["auto", "review"] };
  expect(details({ entity: "setting", changes: mode })).toEqual([
    "Neue Katzen: erst nach Freigabe (sofort in der Galerie)",
  ]);
});

test("odd entries don't break the page", () => {
  const changes = { fields: ["name"], order: [["a"], ["b"]], name: null, nonsense: [1, 2] };
  expect(line({ action: "update_profile", entity: "user", changes }).details).toEqual([]);
  expect(line({ changes }).details).toEqual([]);
});
