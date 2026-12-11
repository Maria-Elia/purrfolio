import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { CAT, ME, THREAD } from "../test/data";
import { mockApi, renderApp } from "../test/utils";

const PATH = `/cats/${CAT.id}/ask`;
const CAT_API = { [`GET /api/gallery/${CAT.id}`]: CAT };
const ASK = `POST /api/cats/${CAT.id}/questions`;

async function writeQuestion() {
  await userEvent.type(await screen.findByLabelText("Deine Frage"), "Mag Luna Hunde?");
  await userEvent.click(screen.getByRole("button", { name: "Frage abschicken" }));
}

test("a visitor writes, logs in, gives a name, and the question is sent", async () => {
  let me: object | number = 401;
  const calls = mockApi({
    ...CAT_API,
    "GET /api/me": () => me,
    "POST /api/auth/request-code": [202, {}],
    "POST /api/auth/verify-code": () => (me = { ...ME, name: null }),
    "PATCH /api/me": () => (me = ME),
    [ASK]: [201, THREAD],
    [`GET /api/threads/${THREAD.id}`]: THREAD,
  });
  renderApp(PATH);
  await writeQuestion();

  await userEvent.type(await screen.findByLabelText("E-Mail-Adresse"), "kim@example.org");
  await userEvent.click(screen.getByRole("button", { name: "Code schicken" }));
  await userEvent.type(await screen.findByLabelText("Code aus der E-Mail"), "123456");
  await userEvent.click(screen.getByRole("button", { name: "Anmelden" }));

  await userEvent.type(await screen.findByLabelText("Dein Name"), "Kim");
  await userEvent.click(screen.getByRole("button", { name: "Frage abschicken" }));

  await expect
    .poll(() => calls.find((c) => c.path.endsWith("/questions"))?.body)
    .toEqual({
      body: "Mag Luna Hunde?",
    });
  await expect.poll(() => sessionStorage.length).toBe(0);
});

test("says who will read the question and links the privacy policy", async () => {
  mockApi(CAT_API);
  renderApp(PATH);
  expect(await screen.findByText(/das Team von Test Rescue lesen sie/)).toBeVisible();
  expect(screen.getAllByRole("link", { name: "Datenschutz" })[0]).toHaveAttribute(
    "href",
    "https://rescue.example/datenschutz",
  );
});

test("the draft survives a reload", async () => {
  mockApi(CAT_API);
  const { unmount } = renderApp(PATH);
  await writeQuestion();
  unmount();
  renderApp(PATH);
  expect(await screen.findByLabelText("Deine Frage")).toHaveValue("Mag Luna Hunde?");
});

test.each([
  [429, /viele Nachrichten/],
  [404, /gerade keine Frage stellen/],
  [500, /Sie ist noch hier/],
])("explains status %i and keeps the text", async (status, message) => {
  mockApi({ ...CAT_API, "GET /api/me": ME, [ASK]: status });
  renderApp(PATH);
  await screen.findByRole("link", { name: "Konto" });
  await writeQuestion();
  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  expect(screen.getByLabelText("Deine Frage")).toHaveValue("Mag Luna Hunde?");
});

test("an expired session leads to the login instead of an error", async () => {
  mockApi({ ...CAT_API, "GET /api/me": ME, [ASK]: 401 });
  renderApp(PATH);
  await screen.findByRole("link", { name: "Konto" });
  await writeQuestion();
  expect(await screen.findByLabelText("E-Mail-Adresse")).toBeVisible();
});

test("rescuers see that they can't ask", async () => {
  const calls = mockApi({ ...CAT_API, "GET /api/me": { ...ME, role: "rescuer" } });
  renderApp(PATH);
  await screen.findByRole("link", { name: "Konto" });
  await writeQuestion();
  expect(await screen.findByRole("alert")).toHaveTextContent(/gerade keine Frage stellen/);
  expect(calls.some((c) => c.method === "POST")).toBe(false);
});
