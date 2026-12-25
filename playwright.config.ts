import { defineConfig } from "@playwright/test"

/** Each test starts the program built by `mise run build`. */
export default defineConfig({
  testDir: "e2e",
  forbidOnly: true,
  fullyParallel: true,
  reporter: [["list"], ["json", { outputFile: "reports/playwright.json" }]],
  outputDir: "reports/playwright",
  timeout: 20_000,
  // What measures speed runs alone, once the rest is done.
  projects: [
    { name: "pages", testIgnore: "speed.spec.ts" },
    { name: "speed", testMatch: "speed.spec.ts", dependencies: ["pages"] },
  ],
  use: { trace: "retain-on-failure", actionTimeout: 5_000 },
})
