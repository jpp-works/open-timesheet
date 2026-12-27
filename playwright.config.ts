import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";
import { E2E_OUTBOX, E2E_STORAGE } from "./tests/e2e/constants";

const PORT = 3200;
const BASE_URL = `http://localhost:${PORT}`;

if (!process.env.TEST_DATABASE_URL?.includes("_test")) {
  throw new Error("The end-to-end tests need TEST_DATABASE_URL (a database ending in _test).");
}

export default defineConfig({
  testDir: "./tests/e2e",
  // Resets and seeds the test database before anything else (never the development one).
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: true,
  // A single server and logins with scrypt (heavy on purpose): with more tests at once, some were
  // left waiting for the sign-in code and timed out.
  workers: 4,
  // The CI machine is slower: 60 s per test instead of 30 s (CI on main timed out in the tests with
  // several sign-ins, Nov 2026).
  timeout: process.env.CI ? 60_000 : 30_000,
  // And each `expect` check without its own timeout (e.g. signing in and checking the code in
  // signIn) gets up to 10 s instead of 5 s. Clicks and `page.goto` do not change.
  expect: { timeout: process.env.CI ? 10_000 : 5_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: BASE_URL,
    locale: "pt-PT",
    timezoneId: "Europe/Lisbon",
    // Only on the retry. Recording the 1st attempt of every test in CI was too heavy: e2e went from
    // 6.3 to 10.9 min (9.4 without screenshots) and there were more timeouts (16 Nov 2026). To
    // investigate a failure that only happens once, turn on "retain-on-first-failure" in a separate
    // PR and remove it afterwards.
    trace: "on-first-retry",
    // In `pnpm test:all` (scripts/test-all.mjs), a screenshot at the end of each test for the visual
    // report; outside it, as always (no screenshots).
    screenshot: process.env.TEST_REPORT_DIR ? "on" : "off",
  },
  projects: [
    // First, the one that checks the seed data before other tests change it.
    {
      name: "seed",
      testMatch: /developer-seed\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "chromium",
      testIgnore: /developer-seed\.spec\.ts/,
      dependencies: ["seed"],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
  // Production build on its own port, connected to the test database, with its own email outbox and
  // without the per-IP limits (every request comes from the same place).
  webServer: {
    command: `pnpm build && pnpm start --port ${PORT}`,
    url: `${BASE_URL}/pt/entrar`,
    reuseExistingServer: false,
    timeout: 240_000,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      BETTER_AUTH_URL: BASE_URL,
      BETTER_AUTH_TRUSTED_ORIGINS: BASE_URL,
      RESEND_API_KEY: "",
      EMAIL_OUTBOX_FILE: E2E_OUTBOX,
      // Logos in a folder of their own, without a bucket.
      S3_BUCKET: "",
      STORAGE_DIR: E2E_STORAGE,
      AUTH_IP_RATE_LIMIT: "off",
      // The day of the prototypes and the seed (only applies on localhost).
      APP_TODAY: "2026-12-03",
    },
  },
});
