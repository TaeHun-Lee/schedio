import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.SCHEDIO_IT_TREND_E2E_PORT ?? "33441");
const stateDirectory = process.env.SCHEDIO_IT_TREND_E2E_STATE;
const outputDirectory = process.env.SCHEDIO_IT_TREND_E2E_OUTPUT;
if (!stateDirectory || !outputDirectory || !Number.isInteger(port) || port < 1024 || port > 65_535) {
  throw new Error("The bounded IT Trend E2E harness requires an isolated state/output directory and valid port.");
}
const quotedState = JSON.stringify(stateDirectory);
const wranglerConfig = "dist/server/wrangler.json";
const migrationCommand = process.env.SCHEDIO_IT_TREND_E2E_SKIP_MIGRATIONS === "1"
  ? ""
  : `node scripts/migration-epoch/d1-cli.mjs migrate --local --ephemeral-empty-approved --persist-to ${quotedState} && `;

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "it-trend.spec.ts",
  outputDir: outputDirectory,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "line",
  timeout: 45_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    { name: "desktop-1440x1000", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 1000 } } },
    { name: "mobile-360x800", use: { ...devices["Pixel 5"], viewport: { width: 360, height: 800 } } },
    { name: "mobile-390x844", use: { ...devices["Pixel 5"], viewport: { width: 390, height: 844 } } },
  ],
  webServer: {
    command: `${migrationCommand}npx wrangler dev --local --persist-to ${quotedState} --port ${port} --config ${wranglerConfig} --var SCHEDIO_SIMULATOR_MODE:enabled`,
    url: `http://127.0.0.1:${port}/api/dashboard`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
