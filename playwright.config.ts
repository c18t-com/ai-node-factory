import { defineConfig } from "@playwright/test"

/** Each test starts the program built by `mise run build`. */
export default defineConfig({
  testDir: "e2e",
  forbidOnly: true,
  reporter: [["list"], ["json", { outputFile: "reports/playwright.json" }]],
  outputDir: "reports/playwright",
  use: { trace: "retain-on-failure" },
})
