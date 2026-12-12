import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { ME, THREAD } from "../test/data";
import { mockApi, renderApp } from "../test/utils";

const API = `GET /api/threads/${THREAD.id}`;
const PATH = `/threads/${THREAD.id}`;

test("the link from an email leads through the login to the thread", async () => {
  let loggedIn = false;
  mockApi({
    "GET /api/me": () => (loggedIn ? ME : 401),
    "POST /api/auth/request-code": [202, {}],
    "POST /api/auth/verify-code": () => {
      loggedIn = true;
      return ME;
    },
    [API]: THREAD,
  });
  renderApp(PATH);
  await userEvent.type(await screen.findByLabelText("E-Mail-Adresse"), "kim@example.org");
  await userEvent.click(screen.getByRole("button", { name: "Code schicken" }));
  await userEvent.type(await screen.findByLabelText("Code aus der E-Mail"), "123456");
  await userEvent.click(screen.getByRole("button", { name: "Anmelden" }));
  expect(await screen.findByRole("heading", { name: "Luna" })).toBeVisible();
});

test("lists the threads with their state", async () => {
  mockApi({
    "GET /api/me": ME,
    "GET /api/threads": [
      THREAD,
      { ...THREAD, id: "2", cat_name: null, waiting_since: "2026-12-10T10:00:00Z" },
    ],
  });
  renderApp("/threads");
  const luna = await screen.findByRole("link", { name: /Luna/ });
  expect(luna).toHaveAttribute("href", PATH);
  expect(luna).toHaveTextContent("beantwortet");
  expect(screen.getByRole("link", { name: /Katze ohne Namen/ })).toHaveTextContent(
    "wartet auf Antwort",
  );
});

test("says when there are no questions yet", async () => {
  mockApi({ "GET /api/me": ME, "GET /api/threads": [] });
  renderApp("/threads");
  expect(await screen.findByText(/Such dir eine Katze aus/)).toBeVisible();
  expect(screen.getByRole("link", { name: "Alle Katzen ansehen" })).toBeVisible();
});

test("tells rescuers that questions about their cats will show up here", async () => {
  mockApi({ "GET /api/me": { ...ME, role: "rescuer" }, "GET /api/threads": [] });
  renderApp("/threads");
  expect(await screen.findByText(/Noch keine Fragen zu euren Katzen/)).toBeVisible();
  expect(screen.queryByRole("link", { name: "Alle Katzen ansehen" })).toBeNull();
});

test("shows the conversation and who wrote what", async () => {
  const deleted = { ...THREAD.messages[1]!, id: "x", author: { name: null, role: null } };
  mockApi({
    "GET /api/me": ME,
    [API]: { ...THREAD, messages: [...THREAD.messages, deleted] },
  });
  renderApp(PATH);
  const [mine, answer, gone] = await screen.findAllByRole("listitem");
  expect(mine).toHaveTextContent(/^Du, 10\. Dezember 2026.*Mag Luna Hunde\?/);
  expect(answer).toHaveTextContent("Anna, Retter:in");
  expect(gone).toHaveTextContent("Gelöschtes Konto");
});

test("rescuers see who is asking", async () => {
  mockApi({
    "GET /api/me": { ...ME, role: "rescuer" },
    [API]: { ...THREAD, adopter: { id: "a", name: "Kim", email: "kim@example.org" } },
  });
  renderApp(PATH);
  expect(await screen.findByRole("link", { name: "kim@example.org" })).toHaveAttribute(
    "href",
    "mailto:kim@example.org",
  );
});

test("a reply appears in the conversation and empties the field", async () => {
  const reply = { ...THREAD.messages[0]!, id: "r", body: "Danke!" };
  const calls = mockApi({
    "GET /api/me": ME,
    [API]: THREAD,
    [`POST /api/threads/${THREAD.id}/messages`]: [
      201,
      { ...THREAD, messages: [...THREAD.messages, reply] },
    ],
  });
  renderApp(PATH);
  const field = await screen.findByLabelText("Deine Nachricht");
  await userEvent.type(field, "Danke!");
  await userEvent.click(screen.getByRole("button", { name: "Abschicken" }));
  expect(await screen.findByText("Danke!", { selector: "p" })).toBeVisible();
  expect(field).toHaveValue("");
  expect(calls.find((c) => c.method === "POST")?.body).toEqual({ body: "Danke!" });
});

test("a failed reply keeps the text", async () => {
  mockApi({ "GET /api/me": ME, [API]: THREAD, [`POST /api/threads/${THREAD.id}/messages`]: 500 });
  renderApp(PATH);
  const field = await screen.findByLabelText("Deine Nachricht");
  await userEvent.type(field, "Danke!");
  await userEvent.click(screen.getByRole("button", { name: "Abschicken" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("wurde nicht verschickt");
  expect(field).toHaveValue("Danke!");
});

test("someone else's thread looks like a missing page", async () => {
  mockApi({ "GET /api/me": ME });
  renderApp(PATH);
  expect(await screen.findByRole("heading", { name: "Hier ist nichts" })).toBeVisible();
});

test("after asking, the adopter learns what happens next", async () => {
  mockApi({
    "GET /api/me": ME,
    [API]: { ...THREAD, waiting_since: "2026-12-10T10:00:00Z" },
  });
  renderApp(PATH);
  expect(
    await screen.findByText(
      `Deine Frage ist angekommen. Wer sich um Luna kümmert, antwortet hier. Sobald eine Antwort da ist, schicken wir dir eine E-Mail an ${ME.email}.`,
    ),
  ).toBeVisible();
});

test("once answered, the note is gone", async () => {
  mockApi({ "GET /api/me": ME, [API]: { ...THREAD, waiting_since: null } });
  renderApp(PATH);
  await screen.findByRole("heading", { name: "Luna" });
  expect(screen.queryByText(/Deine Frage ist angekommen/)).toBeNull();
});
