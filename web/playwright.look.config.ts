import { defineConfig, devices } from "@playwright/test";

/** `make look`: renders the editor page headless, so nothing reaches the screen. */
export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.look.ts",
  reporter: "line",
  projects: [{ name: "webkit", use: { ...devices["Desktop Safari"], deviceScaleFactor: 2 } }],
});
