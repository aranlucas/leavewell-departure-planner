import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "leavewell",
    compatibilityDate: "2026-10-01",
    assets: { notFoundHandling: "single-page-application" },
  },
});
