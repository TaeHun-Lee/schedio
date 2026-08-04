import { defineConfig, devices } from "@playwright/test";
import path from "node:path";

const configuredPort = process.env.SCHEDIO_E2E_PORT ?? "3222";
const e2ePort = Number(configuredPort);
if (!/^\d{1,5}$/.test(configuredPort) || !Number.isInteger(e2ePort) || e2ePort < 1 || e2ePort > 65_535) {
  throw new Error("SCHEDIO_E2E_PORT must be an integer between 1 and 65535.");
}
const baseURL = `http://127.0.0.1:${e2ePort}`;
const e2ePersistPath = process.env.SCHEDIO_E2E_PERSIST_PATH
  ?? path.resolve(`dist/server/.wrangler/e2e-${e2ePort}-${process.pid}`);
process.env.SCHEDIO_E2E_PERSIST_PATH = e2ePersistPath;

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "line",
  use: {
    baseURL,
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
      `node scripts/migration-epoch/d1-cli.mjs migrate --local --ephemeral-empty-approved --persist-to ${e2ePersistPath} && npx wrangler dev --local --port ${e2ePort} --config dist/server/wrangler.json --persist-to ${e2ePersistPath} --var SCHEDIO_SIMULATOR_MODE:enabled`,
    url: `${baseURL}/api/dashboard`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
