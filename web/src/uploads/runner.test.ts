import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cancel, cancelAll, retry, startRunner } from "./runner";
import type { Outcome } from "./send";
import * as store from "./store";

interface Sent {
  item: store.Upload;
  url: (url: string) => void;
  finish: (outcome: Outcome) => void;
}
const { sent, discard } = vi.hoisted(() => ({ sent: [] as Sent[], discard: vi.fn() }));

// Instead of tusd: every file that is sent waits here until the test says how it went.
vi.mock("./send", () => ({
  discard,
  send(item: store.Upload, on: { url: (url: string) => void }) {
    let finish: (outcome: Outcome) => void = () => {};
    const outcome = new Promise<Outcome>((resolve) => (finish = resolve));
    sent.push({ item, url: on.url, finish });
    return { outcome, cancel: () => finish("cancelled") };
  },
}));

const ANNA = "anna";
const callbacks = { onDone: vi.fn(), onPause: vi.fn() };
let online = true;
let stop = () => {};
let clock = 0;

const upload = (id: string, change: Partial<store.Upload> = {}): store.Upload => ({
  id,
  userId: ANNA,
  catId: `cat of ${id}`,
  file: new Blob(["x"]),
  type: "image/jpeg",
  state: "waiting",
  addedAt: clock++,
  ...change,
});
const start = () => (stop = startRunner(ANNA, callbacks));
const ids = async (user = ANNA) => (await store.list(user)).map((item) => item.id);
/** Waits until this many files were sent, and returns the last one. */
const nth = (count: number) =>
  vi.waitFor(() => {
    expect(sent).toHaveLength(count);
    return sent[count - 1]!;
  });
/** Long enough for anything that shouldn't happen. */
const pause = () => new Promise((resolve) => setTimeout(resolve, 50));

beforeEach(() => {
  online = true;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
});

afterEach(async () => {
  stop();
  for (const { finish } of sent) finish("cancelled");
  await pause();
  for (const user of [ANNA, "ben"]) for (const id of await ids(user)) await store.remove(id);
  sent.length = 0;
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

test("sends one file after the other, and only this person's", async () => {
  await store.add(upload("1"));
  await store.add(upload("2"));
  await store.add(upload("b", { userId: "ben" }));
  start();
  const first = await nth(1);
  expect(first.item.id).toBe("1");
  await pause();
  expect(sent).toHaveLength(1);
  first.finish("done");
  expect((await nth(2)).item.id).toBe("2");
  expect(callbacks.onDone).toHaveBeenCalledWith("cat of 1");
  sent[1]!.finish("done");
  await vi.waitFor(async () => expect(await ids()).toEqual([]));
  expect(await ids("ben")).toEqual(["b"]);
});

test("starts as soon as a file is added", async () => {
  start();
  await pause();
  await store.add(upload("1"));
  await nth(1);
});

test("without a connection the file waits for one", async () => {
  online = false;
  await store.add(upload("1"));
  start();
  await pause();
  expect(sent).toHaveLength(0);
  online = true;
  window.dispatchEvent(new Event("online"));
  (await nth(1)).finish("later");
  await pause();
  expect((await store.get("1"))!.state).toBe("waiting");
  window.dispatchEvent(new Event("online"));
  await nth(2);
});

test("goes on where it stopped after the app was closed", async () => {
  await store.add(upload("1"));
  start();
  (await nth(1)).url("/uploads/abc");
  await vi.waitFor(async () => expect((await store.get("1"))!.url).toBe("/uploads/abc"));
  stop();
  sent[0]!.finish("later");
  await pause();
  start();
  expect((await nth(2)).item.url).toBe("/uploads/abc");
});

test("starts over once if the server lost the file", async () => {
  await store.add(upload("1", { url: "/uploads/old" }));
  start();
  (await nth(1)).finish("lost");
  const second = await nth(2);
  expect(second.item.url).toBeUndefined();
  second.finish("lost");
  await vi.waitFor(async () => expect((await store.get("1"))!.state).toBe("failed"));
});

test("a refused file doesn't hold up the next one, and can be tried again", async () => {
  await store.add(upload("1"));
  await store.add(upload("2"));
  start();
  (await nth(1)).finish({ failed: "tooMany" });
  (await nth(2)).finish("done");
  await pause();
  expect(await store.get("1")).toMatchObject({ state: "failed", error: "tooMany" });
  await retry("1");
  expect((await nth(3)).item.id).toBe("1");
});

test("pauses when the server wants a new login", async () => {
  await store.add(upload("1"));
  start();
  (await nth(1)).finish("pause");
  await pause();
  expect(callbacks.onPause).toHaveBeenCalledTimes(1);
  expect(sent).toHaveLength(1);
  expect((await store.get("1"))!.state).toBe("waiting");
});

test("cancelling the file under way goes on with the next", async () => {
  await store.add(upload("1"));
  await store.add(upload("2"));
  start();
  await nth(1);
  await cancel("1");
  expect((await nth(2)).item.id).toBe("2");
  expect(await ids()).toEqual(["2"]);
  expect(callbacks.onDone).not.toHaveBeenCalled();
});

test("logging out leaves nothing behind", async () => {
  await store.add(upload("1", { url: "/uploads/abc" }));
  await store.add(upload("2"));
  await store.add(upload("b", { userId: "ben" }));
  await cancelAll(ANNA);
  expect(await ids()).toEqual([]);
  expect(await ids("ben")).toEqual(["b"]);
  expect(discard).toHaveBeenCalledExactlyOnceWith("/uploads/abc");
});
