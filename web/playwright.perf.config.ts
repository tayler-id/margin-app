import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e/perf",
  testMatch: "**/*.perf.ts",
  reporter: "list",
  workers: 1,
  projects: [{ name: "webkit", use: { ...devices["Desktop Safari"] } }],
});
