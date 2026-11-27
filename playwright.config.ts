import { defineConfig } from "@playwright/test";

import { existsSync } from "node:fs";

const PORT = 4710;

// `pnpm test:e2e:pg` runs the same browser tests through the real test database.
if (process.env.USE_TEST_DB && existsSync(".env.test.local")) process.loadEnvFile(".env.test.local");
const realDb = process.env.USE_TEST_DB ? process.env.TEST_DATABASE_URL : undefined;
const serverEnv: Record<string, string> = realDb
  ? { DATABASE_URL: realDb, OPERATOR_PASSCODE: "test-passcode-1234" }
  : { PGLITE_DIR: ".data/e2e", OPERATOR_PASSCODE: "test-passcode-1234" };

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: realDb ? 15_000 : 8000 },
  globalSetup: "./e2e/global-setup.ts",
  reporter: [["list"]],
  use: { baseURL: `http://127.0.0.1:${PORT}`, viewport: { width: 1440, height: 900 } },
  webServer: {
    // A production build against a fresh embedded database, with the passcode lock on.
    command: `rm -rf .data/e2e && pnpm build && pnpm start -p ${PORT}`,
    url: `http://127.0.0.1:${PORT}/login`,
    timeout: 240_000,
    reuseExistingServer: false,
    env: serverEnv,
  },
});
