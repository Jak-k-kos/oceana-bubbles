// Changed for the Oceana fork, 2026-11-29: paths now sit under the repo's sub-path (BASE_URL).
import { resolve } from "path";
import path from "path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Served from a GitHub Pages project site, so everything lives under the repo's name.
// Change BASE if the repo is named differently.
const BASE = "/oceana-bubbles/";

export default defineConfig({
  base: BASE,
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        background: resolve(__dirname, "src/background/background.html"),
        action: resolve(__dirname, "src/action/action.html"),
        settings: resolve(__dirname, "src/settings/settings.html"),
        contextMenu: resolve(__dirname, "src/contextMenu/contextMenu.html"),
        oceanaLink: resolve(__dirname, "src/oceana/link.html"),
        oceanaTracker: resolve(__dirname, "src/oceana/tracker.html"),
        oceanaPrompt: resolve(__dirname, "src/oceana/prompt.html"),
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
