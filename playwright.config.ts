import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "line",
  use: {
    baseURL: "http://127.0.0.1:3222",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop-chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 1000 },
      },
    },
    {
      name: "mobile-chromium",
      use: {
        ...devices["Pixel 5"],
      },
    },
  ],
  webServer: {
    command:
      "npx wrangler d1 migrations apply site-creator-d1 --local --config dist/server/wrangler.json && npx wrangler dev --local --port 3222 --config dist/server/wrangler.json --var SCHEDIO_SIMULATOR_MODE:enabled",
    url: "http://127.0.0.1:3222/api/dashboard",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
