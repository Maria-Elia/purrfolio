import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { CAT, ME } from "../test/data";
import { mockApi, renderApp } from "../test/utils";

const API = `GET /api/gallery/${CAT.id}`;
const PATH = `/cats/${CAT.id}`;

test("introduces the cat in a sentence", async () => {
  mockApi({ [API]: CAT });
  renderApp(PATH);
  expect(await screen.findByRole("heading", { level: 1, name: "Luna" })).toBeVisible();
  expect(screen.getByText(/^Weiblich, .+, kastriert\. Wohnt in Chania\.$/)).toBeVisible();
  expect(screen.getByText("Luna wurde am Hafen gefunden.")).toHaveAttribute("lang", "de");
  expect(screen.getByRole("img", { name: "Foto von Luna" })).toHaveAttribute(
    "src",
    "/media/a-full.webp",
  );
  expect(document.title).toBe("Luna | Purrfolio");
});

test("says what is known and what isn't", async () => {
  mockApi({ [API]: CAT });
  renderApp(PATH);
  const row = async (name: string) =>
    (await screen.findByText(name, { selector: "dt" })).parentElement!;
  expect(await row("Katzen")).toHaveTextContent("ja");
  expect(await row("Kinder")).toHaveTextContent("nein");
  expect(await row("Hunde")).toHaveTextContent("wissen wir noch nicht");
  expect(await row("FIV")).toHaveTextContent("negativ, getestet am 2. November 2026");
  expect(await row("FeLV")).toHaveTextContent("wissen wir noch nicht");
  expect(await row("Geimpft")).toHaveTextContent("Rabies (1. Oktober 2026)");
  expect(await row("Energie")).toHaveTextContent("aktiv");
  expect(await row("Mikrochip")).toHaveTextContent("ja");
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
  expect(await screen.findByRole("img", { name: "Foto von Luna" })).toBeVisible();
  expect(screen.queryByRole("img", { name })).toBeNull();
});
