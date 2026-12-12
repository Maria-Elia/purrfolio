import { createReadStream, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { loadEnv, type Plugin } from "vite";
import { defineConfig } from "vitest/config";

/** tusd forwards this header to the API's upload hooks. In production Caddy adds it. */
const hookSecret =
  process.env.HOOK_SECRET ??
  loadEnv("development", resolve(import.meta.dirname, ".."), "").HOOK_SECRET;

const MEDIA_FILE = /^[0-9a-f]{32}(-(full|thumb|poster))?\.(webp|mp4)$/;

/** Development only: serves processed media. In production Caddy asks the API first. */
function devMedia(dir: string): Plugin {
  return {
    name: "purrfolio-dev-media",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/media", (req, res, next) => {
        const name = (req.url ?? "").split("?")[0]!.slice(1);
        const file = join(dir, name);
        if (!MEDIA_FILE.test(name) || !existsSync(file)) return next();
        res.setHeader("Content-Type", name.endsWith(".mp4") ? "video/mp4" : "image/webp");
        createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig({
  cacheDir: process.env.CACHE_DIR ?? "node_modules/.vite",
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: "script", // a file of its own, so plan 8 can forbid inline scripts
      pwaAssets: { preset: "minimal-2023", image: "public/icon.svg" },
      manifest: {
        name: "Purrfolio",
        short_name: "Purrfolio",
        lang: "de",
        display: "standalone",
        start_url: "/",
        theme_color: "#f7fafb",
        background_color: "#f7fafb",
      },
      workbox: {
        // The app itself works offline. Data and photos always come from the server.
        globPatterns: ["**/*.{js,css,html,svg,png,ico,woff2}"],
        globIgnores: ["**/*hebrew*", "**/*devanagari*"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/(api|media|uploads|branding)\//],
      },
    }),
    devMedia(resolve(import.meta.dirname, process.env.MEDIA_DIR ?? "../data/media")),
  ],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      // The end-to-end tests bring their own (playwright.config.ts).
      "/api": process.env.API_URL ?? "http://127.0.0.1:8000",
      // xfwd: tusd builds the address of an upload from X-Forwarded-Host.
      // The secret overwrites any the browser sent.
      "/uploads": {
        target: process.env.TUSD_URL ?? "http://127.0.0.1:1080",
        xfwd: true,
        headers: hookSecret ? { "X-Hook-Secret": hookSecret } : {},
      },
    },
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    environment: "jsdom",
    environmentOptions: { jsdom: { url: "http://localhost:5173" } },
    setupFiles: ["src/test/setup.ts"],
    css: false,
  },
});
