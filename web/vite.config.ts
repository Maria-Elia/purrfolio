import { createReadStream, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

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
  plugins: [react(), devMedia(resolve(import.meta.dirname, "../data/media"))],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:8000" },
  },
  test: {
    environment: "jsdom",
    environmentOptions: { jsdom: { url: "http://localhost:5173" } },
    setupFiles: ["src/test/setup.ts"],
    css: false,
  },
});
