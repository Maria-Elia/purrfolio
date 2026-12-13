import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { SETTINGS } from "../test/data";
import { mockApi, renderApp } from "../test/utils";

const PLAUSIBLE = {
  provider: "plausible",
  script_url: "https://plausible.io/js/script.js",
  site_id: "katzen.example.org",
} as const;
const withStatistics = (analytics: unknown = PLAUSIBLE) => ({
  "GET /api/me": 401,
  "GET /api/settings/public": { ...SETTINGS, analytics },
});
const script = () => document.getElementById("purrfolio-analytics") as HTMLScriptElement | null;
const banner = () => screen.queryByRole("region", { name: "Dürfen wir zählen?" });

test("without a statistics service nobody is asked", async () => {
  mockApi({ "GET /api/me": 401 });
  renderApp("/datenschutz");
  await screen.findByRole("heading", { level: 1 });
  expect(banner()).toBeNull();
  expect(screen.queryByRole("button", { name: "Statistik" })).toBeNull();
});

test("nothing is counted before the visitor agrees", async () => {
  mockApi(withStatistics());
  renderApp("/datenschutz");
  expect(await screen.findByRole("region", { name: "Dürfen wir zählen?" })).toHaveTextContent(
    "Plausible Analytics",
  );
  expect(script()).toBeNull();
  // Both answers look the same: declining is as easy as agreeing.
  const no = screen.getByRole("button", { name: "Ablehnen" });
  expect(no.className).toBe(screen.getByRole("button", { name: "Erlauben" }).className);
});

test("declining keeps the statistics off and is remembered", async () => {
  mockApi(withStatistics());
  const { unmount } = renderApp("/");
  await userEvent.click(await screen.findByRole("button", { name: "Ablehnen" }));
  expect(banner()).toBeNull();
  expect(script()).toBeNull();
  expect(JSON.parse(localStorage.getItem("consent")!)).toMatchObject({ analytics: false });
  unmount();
  renderApp("/datenschutz");
  await screen.findByText("Aktueller Status: Einwilligung abgelehnt.");
  expect(banner()).toBeNull();
});

test("agreeing loads the service with this installation's site", async () => {
  mockApi(withStatistics());
  renderApp("/");
  await userEvent.click(await screen.findByRole("button", { name: "Erlauben" }));
  expect(script()).toHaveAttribute("src", PLAUSIBLE.script_url);
  expect(script()?.dataset.domain).toBe("katzen.example.org");
  expect(banner()).toBeNull();
});

test("umami gets its website id", async () => {
  mockApi(withStatistics({ provider: "umami", script_url: "/stats/script.js", site_id: "abc" }));
  renderApp("/");
  await userEvent.click(await screen.findByRole("button", { name: "Erlauben" }));
  expect(script()?.dataset.websiteId).toBe("abc");
});

test("the footer lets visitors change their mind, and withdrawing stops the counting", async () => {
  mockApi(withStatistics());
  renderApp("/");
  await userEvent.click(await screen.findByRole("button", { name: "Erlauben" }));
  await userEvent.click(screen.getByRole("button", { name: "Statistik" }));
  await userEvent.click(await screen.findByRole("button", { name: "Ablehnen" }));
  expect(script()).toBeNull();
  expect(localStorage.getItem("plausible_ignore")).toBe("true");
  expect(localStorage.getItem("umami.disabled")).toBe("1");
});

test("the privacy page explains the statistics and offers the choice again", async () => {
  mockApi(withStatistics());
  renderApp("/datenschutz");
  expect(await screen.findByText(/Plausible Insights OÜ/)).toBeVisible();
  expect(screen.getByText(/Art. 6 Abs. 1 lit. a DSGVO und § 25 Abs. 1 TDDDG/)).toBeVisible();
  expect(screen.getByRole("heading", { level: 2, name: /Reichweitenmessung/ })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Ablehnen" }));
  await userEvent.click(screen.getByRole("button", { name: "Einstellung ändern" }));
  expect(banner()).toBeVisible();
});

const GOATCOUNTER = {
  provider: "goatcounter",
  script_url: "https://gc.zgo.at/count.js",
  site_id: "https://katzen.goatcounter.com/count",
} as const;

test("goatcounter counts each page itself, only after consent and without the query", async () => {
  const counted: string[] = [];
  const home = () => screen.getAllByRole("link").find((link) => link.getAttribute("href") === "/")!;
  mockApi(withStatistics(GOATCOUNTER));
  renderApp("/datenschutz?email=lena@example.org");
  await userEvent.click(await screen.findByRole("button", { name: "Erlauben" }));
  expect(script()?.dataset.goatcounter).toBe(GOATCOUNTER.site_id);
  expect(window.goatcounter?.no_onload).toBe(true);
  // The script arrives a moment later; the first page is counted then.
  window.goatcounter!.count = ({ path }) => counted.push(path);
  await waitFor(() => expect(counted).toEqual(["/datenschutz"]));
  await userEvent.click(home());
  await waitFor(() => expect(counted).toEqual(["/datenschutz", "/"]));
  await userEvent.click(screen.getByRole("button", { name: "Statistik" }));
  await userEvent.click(await screen.findByRole("button", { name: "Ablehnen" }));
  await userEvent.click(screen.getByRole("link", { name: "Datenschutz" }));
  await new Promise((done) => setTimeout(done, 300));
  expect(counted).toEqual(["/datenschutz", "/"]);
});

test("the privacy page names goatcounter's service or our own server", async () => {
  mockApi(withStatistics(GOATCOUNTER));
  const { unmount } = renderApp("/datenschutz");
  expect(await screen.findByText(/Martin Tournoij, Irland/)).toBeVisible();
  unmount();
  mockApi(withStatistics({ ...GOATCOUNTER, site_id: "https://statistik.example.org/count" }));
  renderApp("/datenschutz");
  expect(await screen.findByText(/GoatCounter ein, die auf unserem eigenen Server/)).toBeVisible();
});
