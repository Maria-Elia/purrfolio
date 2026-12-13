import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Media, StaffCat } from "../api/client";
import { leave } from "../lib/leave";
import { MY_CAT, RESCUER } from "../test/data";
import { mockApi, renderApp } from "../test/utils";
import { addSent, refOf, removeSent } from "../uploads/sent";
import * as store from "../uploads/store";

vi.mock("../lib/leave", () => ({ leave: vi.fn() }));
// The queue stands still, so that its tiles can be looked at.
vi.mock("../uploads/send", () => ({
  send: () => ({ outcome: new Promise(() => {}), cancel: () => {} }),
  discard: vi.fn(),
}));

const EXPECTED_REF = "3eb1bd439947eb76";
const API = `/api/cats/${MY_CAT.id}`;
const PATH = `/my/cats/${MY_CAT.id}`;
const photo = (id: string, change: Partial<Media> = {}): Media => ({
  id,
  kind: "photo",
  status: "ready",
  position: 0,
  duration_seconds: null,
  thumb_url: `/media/${id}-thumb.webp`,
  full_url: `/media/${id}.webp`,
  video_url: null,
  ...change,
});
const upload = (change: Partial<store.Upload> = {}): store.Upload => ({
  id: crypto.randomUUID(),
  userId: RESCUER.id,
  catId: MY_CAT.id,
  file: new Blob(["x"]),
  type: "image/jpeg",
  state: "waiting",
  addedAt: 1,
  ...change,
});

function start(change: Partial<StaffCat> = {}, routes: Parameters<typeof mockApi>[0] = {}) {
  const calls = mockApi({
    "GET /api/me": RESCUER,
    [`GET ${API}`]: { ...MY_CAT, ...change },
    [`PATCH ${API}`]: { ...MY_CAT, ...change },
    ...routes,
  });
  renderApp(PATH);
  return calls;
}

/** The browser turns the photo into a JPEG. jsdom can't, so this stands in for it. */
beforeEach(() => {
  vi.mocked(leave).mockClear();
  vi.stubGlobal("createImageBitmap", () =>
    Promise.resolve({ width: 10, height: 10, close: () => {} }),
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    fillRect() {},
    drawImage() {},
  } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) =>
    done(new Blob(["x"], { type: "image/jpeg" })),
  );
});

afterEach(async () => {
  vi.restoreAllMocks();
  removeSent("sent");
  for (const item of await store.list(RESCUER.id)) await store.remove(item.id);
});

test("photos, videos and what is still being prepared", async () => {
  start({
    media: [
      photo("a"),
      photo("b", { status: "processing", thumb_url: null }),
      photo("c", { status: "failed", thumb_url: null }),
      photo("d", { status: "uploading", thumb_url: null }),
      photo("e", { kind: "video" }),
    ],
  });
  expect(await screen.findByRole("button", { name: "Foto 1" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Foto 2" })).toHaveTextContent("Wird vorbereitet");
  expect(screen.getByRole("button", { name: "Foto 3" })).toHaveTextContent(
    "Das hat nicht geklappt",
  );
  expect(screen.getByRole("button", { name: "Video 4" })).toBeVisible();
  expect(screen.queryByRole("button", { name: /Ähnliche Katze als Bild/ })).toBeNull();
});

test("another photo becomes the cover, with all ids in the new order", async () => {
  const calls = start(
    { media: [photo("a"), photo("b"), photo("d", { status: "uploading", thumb_url: null })] },
    { [`PUT ${API}/media/order`]: [] },
  );
  await userEvent.click(await screen.findByRole("button", { name: "Foto 1" }));
  expect(screen.queryByRole("button", { name: "Als Titelbild" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Schließen" }));
  await userEvent.click(screen.getByRole("button", { name: "Foto 2" }));
  await userEvent.click(screen.getByRole("button", { name: "Als Titelbild" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(calls.find((c) => c.method === "PUT")!.body).toEqual({ media_ids: ["b", "a", "d"] });
});

test("deleting asks first", async () => {
  const calls = start({ media: [photo("a")] }, { [`DELETE ${API}/media/a`]: 204 });
  await userEvent.click(await screen.findByRole("button", { name: "Foto 1" }));
  await userEvent.click(screen.getByRole("button", { name: "Löschen" }));
  expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  await userEvent.click(screen.getByRole("button", { name: "Ja, löschen" }));
  await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
});

test("a chosen photo waits in the queue", async () => {
  start();
  const file = new File(["x"], "luna.jpg", { type: "image/jpeg" });
  await userEvent.upload(await screen.findByLabelText("Foto oder Video"), file);
  expect(await screen.findByText("Wartet")).toBeVisible();
  expect(await store.list(RESCUER.id)).toMatchObject([
    { catId: MY_CAT.id, type: "image/jpeg", state: "waiting" },
  ]);
  await userEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
  await waitFor(() => expect(screen.queryByText("Wartet")).toBeNull());
});

test("a file that can't be uploaded says why", async () => {
  start();
  const file = new File(["x"], "luna.avi", { type: "video/x-msvideo" });
  await userEvent.upload(await screen.findByLabelText("Foto oder Video"), file);
  expect(await screen.findByText(/luna\.avi: Dieses Videoformat geht nicht/)).toBeVisible();
  expect(await store.list(RESCUER.id)).toEqual([]);
});

test("no more than the limit", async () => {
  const many = (kind: "photo" | "video", count: number) =>
    Array.from({ length: count }, (_, i) => photo(`${kind}${i}`, { kind }));
  start({ media: [...many("photo", 10), ...many("video", 3)] });
  expect(await screen.findByText(/Mehr als 10 Fotos und 3 Videos/)).toBeVisible();
  expect(screen.queryByLabelText("Foto oder Video")).toBeNull();
});

test("a failed upload can be tried again", async () => {
  await store.add(upload({ state: "failed", error: "tooBig" }));
  start();
  expect(await screen.findByText("Die Datei ist zu groß.")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Noch mal" }));
  expect(await screen.findByText("Wartet")).toBeVisible();
});

test("a sent photo keeps showing until the server's pictures are ready", async () => {
  const ref = await refOf("/uploads/0123456789abcdef0123456789abcdef");
  addSent({
    id: "sent",
    catId: MY_CAT.id,
    ref,
    file: new Blob(["x"]),
    type: "image/jpeg",
    sentAt: Date.now(),
  });
  start({ media: [photo("d", { status: "processing", thumb_url: null, upload_ref: ref })] });
  expect(await screen.findByText("Fast fertig")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Foto 1" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Ähnliche Katze als Bild" })).toBeNull();
});

test("the server's picture takes over once it is ready", async () => {
  const ref = await refOf("/uploads/0123456789abcdef0123456789abcdef");
  addSent({
    id: "sent",
    catId: MY_CAT.id,
    ref,
    file: new Blob(["x"]),
    type: "image/jpeg",
    sentAt: Date.now(),
  });
  start({ media: [photo("d", { upload_ref: ref })] });
  expect(await screen.findByRole("button", { name: "Foto 1" })).toBeVisible();
  expect(screen.queryByText("Fast fertig")).toBeNull();
});

test("the reference matches the server's hash of the upload id", async () => {
  // hashlib.sha256(b"0123456789abcdef0123456789abcdef").hexdigest()[:16]
  expect(await refOf("https://example.org/uploads/0123456789abcdef0123456789abcdef")).toBe(
    EXPECTED_REF,
  );
});

test("without a photo the rescuer picks a drawn cat", async () => {
  const calls = start({ media: [], drawing: null });
  await userEvent.click(await screen.findByRole("button", { name: "Ähnliche Katze als Bild" }));
  const sheet = screen.getByRole("dialog", { name: "Noch kein Foto?" });
  await userEvent.click(within(sheet).getByLabelText("tricolor"));
  await userEvent.click(within(sheet).getByRole("button", { name: "Übernehmen" }));
  await waitFor(() =>
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ drawing: "calico" }),
  );
});

test("the list says what is uploading", async () => {
  await store.add(upload());
  await store.add(upload());
  mockApi({ "GET /api/me": RESCUER, "GET /api/cats": [MY_CAT] });
  renderApp("/my/cats");
  expect(await screen.findByText("2 Dateien werden hochgeladen")).toBeVisible();
});

test("logging out with waiting uploads asks first, then clears them", async () => {
  await store.add(upload());
  mockApi({ "GET /api/me": RESCUER, "POST /api/auth/logout": 204 });
  renderApp("/account");
  await screen.findByRole("heading", { name: "Konto" });
  // The queue is read from the phone a moment after the page is there.
  await new Promise((resolve) => setTimeout(resolve, 50));
  await userEvent.click(screen.getByRole("button", { name: "Abmelden" }));
  expect(screen.getByText(/Eine Datei ist noch nicht hochgeladen/)).toBeVisible();
  expect(leave).not.toHaveBeenCalled();
  await userEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Abmelden" }),
  );
  await waitFor(() => expect(leave).toHaveBeenCalled());
  expect(await store.list(RESCUER.id)).toEqual([]);
});
