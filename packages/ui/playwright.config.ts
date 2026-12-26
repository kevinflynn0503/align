import { defineConfig, devices } from "@playwright/test";

/**
 * Browser golden paths against the Vite mock-Host build
 * (`pnpm --filter @align/ui dev` on :5180).
 */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://127.0.0.1:5180",
    trace: "on-first-retry",
    viewport: { width: 1440, height: 900 },
    // The paths read the Chinese copy; the UI follows the browser language when nothing is stored.
    locale: "zh-CN",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
      },
    },
  ],
  webServer: {
    command: "pnpm dev",
    url: "http://127.0.0.1:5180",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
