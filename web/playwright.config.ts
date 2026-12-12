import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// uv's own Python if it's there: killing "uv run" on Windows leaves Python behind.
const windowsPython = "../api/.venv/Scripts/python.exe";
const python = existsSync(windowsPython) ? ".venv\\Scripts\\python.exe" : "uv run --no-sync python";

// One secret for the API (via e2e_server.py) and Vite, which adds it to tusd's requests.
process.env.HOOK_SECRET ??= randomBytes(36).toString("base64url");

/** End-to-end tests against the real API, worker and tusd, in a Chrome that is already installed. */
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  reporter: "list",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  globalTeardown: "./e2e/teardown.ts",
  use: {
    ...devices["Pixel 7"],
    channel: "chrome",
    locale: "de-DE",
    baseURL: "http://localhost:5174",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: `${python} scripts/e2e_server.py`,
      cwd: "../api",
      url: "http://127.0.0.1:8001/api/settings/public",
      timeout: 120_000,
    },
    {
      // The built app under the production Content-Security-Policy, next to a development
      // server: its own output folder and cache.
      command:
        "npx vite build --outDir node_modules/.e2e-dist --emptyOutDir && npx vite preview --outDir node_modules/.e2e-dist --port 5174 --strictPort",
      timeout: 180_000,
      url: "http://localhost:5174",
      env: {
        API_URL: "http://127.0.0.1:8001",
        TUSD_URL: "http://127.0.0.1:1081",
        MEDIA_DIR: "../data/e2e/media",
        CACHE_DIR: "node_modules/.vite-e2e",
        HOOK_SECRET: process.env.HOOK_SECRET,
      },
    },
  ],
});
