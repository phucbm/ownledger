import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const version = (JSON.parse(readFileSync(here("../package.json"), "utf8")) as { version: string }).version;

/** Stamps the service worker's cache name with this build, so each release drops the old cache. */
const stampServiceWorker = () => ({
  name: "stamp-sw",
  apply: "build" as const,
  closeBundle() {
    const f = here("../assets/sw.js");
    writeFileSync(f, readFileSync(f, "utf8").replace("__BUILD__", `${version}-${Date.now().toString(36)}`));
  },
});
const api = "http://localhost:8787";

export default defineConfig({
  root: here("."),
  base: "/",
  plugins: [react(), tailwindcss(), stampServiceWorker()],
  resolve: { alias: { "@": here("./src") } },
  build: { outDir: here("../assets"), emptyOutDir: true, assetsDir: "static" },
  server: {
    port: 5173,
    proxy: { "/api": api, "/auth": api, "/mcp": api },
  },
});
