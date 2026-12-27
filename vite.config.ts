import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { securityHeaders } from "./server.mjs";

export default defineConfig({
  plugins: [
    react(),
    {
      name: "leavewell-pages-headers",
      apply: "build",
      generateBundle() {
        const headers = Object.entries(securityHeaders).map(
          ([name, value]) => `  ${name}: ${value}`,
        );

        this.emitFile({
          type: "asset",
          fileName: "_headers",
          source: ["/*", ...headers, "/sw.js", "  Cache-Control: no-cache", ""].join("\n"),
        });
      },
    },
    VitePWA({
      injectRegister: false,
      manifest: false,
      workbox: {
        cacheId: "leavewell-shell",
        globPatterns: [
          "index.html",
          "assets/**/*.{js,css}",
          "icon.svg",
          "icon-*.png",
          "apple-touch-icon.png",
          "manifest.webmanifest",
        ],
        navigateFallback: "/index.html",
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
      },
    }),
  ],
});
