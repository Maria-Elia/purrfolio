import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { setLanguage } from "../i18n";
import { CAT, ME, SETTINGS } from "../test/data";
import { mockApi, renderApp } from "../test/utils";

const API = `GET /api/gallery/${CAT.id}`;
const PATH = `/cats/${CAT.id}`;

test("introduces the cat in a sentence", async () => {
  mockApi({ [API]: CAT });
  renderApp(PATH);
  expect(await screen.findByRole("heading", { level: 1, name: "Luna" })).toBeVisible();
  expect(screen.getByText(/^Weiblich, .+, kastriert\. Wohnt in Chania\.$/)).toBeVisible();
  expect(screen.getByText("Luna wurde am Hafen gefunden.")).toHaveAttribute("lang", "de");
  const photo = screen.getByRole("button", { name: "Foto von Luna groß zeigen" });
  expect(photo.querySelector("img")).toHaveAttribute("src", "/media/a-full.webp");
  expect(document.title).toBe("Luna | Purrfolio");
});

test("says what is known and what isn't", async () => {
  mockApi({ [API]: CAT });
  renderApp(PATH);
  const row = async (name: string) =>
    (await screen.findByText(name, { selector: "dt" })).parentElement!;
  expect(await row("Katzen")).toHaveTextContent("ja");
  expect(await row("Kinder")).toHaveTextContent("nein");
  expect(await row("FIV")).toHaveTextContent("negativ, getestet am 2. November 2026");
  expect(await row("Geimpft")).toHaveTextContent("Tollwut (1. Oktober 2026)");
  expect(await row("Energie")).toHaveTextContent("aktiv");
  expect(await row("Mikrochip")).toHaveTextContent("ja");
  // Unknown facts get no row of their own, only one line.
  expect(screen.queryByText("Hunde", { selector: "dt" })).toBeNull();
  expect(
    screen.getByText(/^Noch nicht bekannt: .*Hunde.*FeLV.*\. Frag gern nach\.$/),
  ).toBeVisible();
});

test("explains how an adoption works when the rescue wrote it down", async () => {
  mockApi({
    [API]: CAT,
    "GET /api/settings/public": {
      ...SETTINGS,
      adoption_text_de: "Schutzgebühr 250 Euro.\n\nDie Reise dauert etwa zwei Wochen.",
    },
  });
  renderApp(PATH);
  const fold = await screen.findByText("So läuft eine Adoption");
  expect(screen.getByText(/^Schutzgebühr 250 Euro\./)).not.toBeVisible();
  await userEvent.click(fold);
  expect(screen.getByText(/^Schutzgebühr 250 Euro\./)).toBeVisible();
  expect(screen.getByText(/^Schutzgebühr 250 Euro\./)).toHaveTextContent(
    "Schutzgebühr 250 Euro. Die Reise dauert etwa zwei Wochen.",
  );
});

test("falls back to the German adoption text in English", async () => {
  mockApi({
    [API]: CAT,
    "GET /api/settings/public": { ...SETTINGS, adoption_text_de: "Schutzgebühr 250 Euro." },
  });
  setLanguage("en");
  renderApp(PATH);
  await userEvent.click(await screen.findByText("How adoption works"));
  expect(screen.getByText("Schutzgebühr 250 Euro.")).toBeVisible();
});

test("shows videos with their poster", async () => {
  const video = {
    ...CAT.media[0]!,
    id: "v",
    kind: "video" as const,
    full_url: "/media/v-poster.webp",
    video_url: "/media/v.mp4",
  };
  mockApi({ [API]: { ...CAT, media: [...CAT.media, video] } });
  renderApp(PATH);
  const element = await screen.findByLabelText("Video von Luna");
  expect(element).toHaveAttribute("src", "/media/v.mp4");
  expect(element).toHaveAttribute("poster", "/media/v-poster.webp");
});

test("says when a cat is reserved or can move later", async () => {
  mockApi({ [API]: { ...CAT, status: "reserved" } });
  const { unmount } = renderApp(PATH);
  expect(await screen.findByText(/Schon reserviert\./)).toBeVisible();
  unmount();

  mockApi({ [API]: { ...CAT, status: "available_from", available_from: "2027-03-07" } });
  renderApp(PATH);
  expect(await screen.findByText(/Kann ab 7\. März 2027 umziehen\./)).toBeVisible();
});

test("visitors and adopters can ask, rescuers can't", async () => {
  mockApi({ [API]: CAT, "GET /api/me": ME });
  const { unmount } = renderApp(PATH);
  expect(await screen.findByRole("link", { name: "Frag nach Luna" })).toHaveAttribute(
    "href",
    `${PATH}/ask`,
  );
  unmount();

  mockApi({ [API]: CAT, "GET /api/me": { ...ME, role: "rescuer" } });
  renderApp(PATH);
  await screen.findByRole("link", { name: "Konto" });
  await screen.findByRole("heading", { level: 1 });
  expect(screen.queryByRole("link", { name: "Frag nach Luna" })).toBeNull();
});

test("a missing cat gets a friendly page", async () => {
  mockApi();
  renderApp(PATH);
  const heading = await screen.findByRole("heading", { name: "Hier ist nichts" });
  expect(within(heading.parentElement!).getByRole("link")).toHaveAttribute("href", "/");
});

test("shows the chosen drawing only until there is a photo", async () => {
  const name = "Gezeichnete Katze, noch kein Foto von Luna";
  mockApi({ [API]: { ...CAT, drawing: "calico", media: [] } });
  const { unmount } = renderApp(PATH);
  const drawing = await screen.findByRole("img", { name });
  expect(drawing).toHaveAttribute("src", "/drawings/calico.svg");
  unmount();

  mockApi({ [API]: { ...CAT, drawing: "calico" } });
  renderApp(PATH);
  expect(await screen.findByRole("button", { name: "Foto von Luna groß zeigen" })).toBeVisible();
  expect(screen.queryByRole("img", { name })).toBeNull();
});

const SECOND = {
  ...CAT.media[0]!,
  id: "0b0f1f6e-0000-4000-8000-0000000000cc",
  position: 1,
  thumb_url: "/media/b-thumb.webp",
  full_url: "/media/b-full.webp",
};

test("a photo opens whole and large, and closes again", async () => {
  mockApi({ [API]: { ...CAT, media: [...CAT.media, SECOND] } });
  renderApp(PATH);
  const [, second] = await screen.findAllByRole("button", { name: "Foto von Luna groß zeigen" });
  await userEvent.click(second!);
  const viewer = within(screen.getByRole("dialog", { name: "Fotos von Luna" }));
  expect(viewer.getByText("2 / 2")).toBeVisible();
  expect(viewer.getByRole("img", { name: "Foto von Luna" })).toHaveAttribute(
    "src",
    "/media/b-full.webp",
  );
  expect(viewer.getByRole("button", { name: "Nächstes Foto" })).toBeDisabled();
  expect(viewer.getByRole("button", { name: "Vorheriges Foto" })).toBeEnabled();
  expect(window.history.state.photoViewer).toBe(true);

  await userEvent.click(viewer.getByRole("button", { name: "Schließen" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(window.history.state?.photoViewer).toBeUndefined();
});

test("one photo needs no count and no arrows; videos stay on the page", async () => {
  const video = {
    ...CAT.media[0]!,
    id: "0b0f1f6e-0000-4000-8000-0000000000dd",
    kind: "video",
    full_url: "/media/v-poster.webp",
    video_url: "/media/v.mp4",
  };
  mockApi({ [API]: { ...CAT, media: [...CAT.media, video] } });
  renderApp(PATH);
  const buttons = await screen.findAllByRole("button", { name: "Foto von Luna groß zeigen" });
  expect(buttons).toHaveLength(1);
  await userEvent.click(buttons[0]!);
  const viewer = within(screen.getByRole("dialog", { name: "Fotos von Luna" }));
  expect(viewer.queryByText(/\d \/ \d/)).toBeNull();
  expect(viewer.queryByRole("button", { name: "Nächstes Foto" })).toBeNull();
});

test("a text in the other language is shown translated, the original a tap away", async () => {
  mockApi({
    [API]: {
      ...CAT,
      description: "Luna was found at the harbour.",
      description_lang: "en",
      description_translation: "Luna wurde am Hafen gefunden.",
    },
  });
  renderApp(PATH);
  expect(await screen.findByText("Luna wurde am Hafen gefunden.")).toHaveAttribute("lang", "de");
  expect(screen.getByText(/Automatisch übersetzt\./)).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Original zeigen" }));
  expect(screen.getByText("Luna was found at the harbour.")).toHaveAttribute("lang", "en");
  expect(screen.queryByText(/Automatisch übersetzt\./)).toBeNull();

  await userEvent.click(screen.getByRole("button", { name: "Übersetzung zeigen" }));
  expect(screen.getByText("Luna wurde am Hafen gefunden.")).toBeVisible();
});

test("a text without translation is shown as written", async () => {
  mockApi({ [API]: { ...CAT, description: "Found at the harbour.", description_lang: "en" } });
  renderApp(PATH);
  expect(await screen.findByText("Found at the harbour.")).toHaveAttribute("lang", "en");
  expect(screen.queryByText(/übersetzt/)).toBeNull();
  expect(screen.queryByRole("button", { name: /Original/ })).toBeNull();
});
