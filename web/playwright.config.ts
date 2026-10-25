import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  reporter: "list",
  projects: [{ name: "webkit", use: { ...devices["Desktop Safari"] } }],
});
