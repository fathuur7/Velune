import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
// @ts-expect-error Pure ESM build helper script without .d.ts
import { catalinaCompatPlugin } from "./scripts/catalinaCss.mjs";

const host = process.env.TAURI_DEV_HOST;
const isCatalinaBuild = process.env.VELUNE_CATALINA === "1";

export default defineConfig({
  plugins: isCatalinaBuild
    ? [react(), tailwindcss(), catalinaCompatPlugin()]
    : [react(), tailwindcss()],
  clearScreen: false,
  build: isCatalinaBuild
    ? {
        target: "safari13",
        cssTarget: "safari13",
      }
    : undefined,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
