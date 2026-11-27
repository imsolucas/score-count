import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";

// `pnpm test:pg` sets USE_TEST_DB to run the suite against the real test database.
if (process.env.USE_TEST_DB && existsSync(".env.test.local")) process.loadEnvFile(".env.test.local");

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // All files share one database and only one game may be live at a time.
    fileParallelism: false,
  },
});
