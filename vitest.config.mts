import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// `pnpm test:all` (scripts/test-all.mjs) passes the HTML report folder here; without it, only the
// terminal report, as always (CI and `pnpm test` do not change).
const report = process.env.TEST_REPORT_DIR;

const shared = {
  exclude: ["node_modules/**", ".next/**", "tests/e2e/**", "generated/**"],
  env: { TZ: "Europe/Lisbon" },
};

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    // "server-only" only exists for Next; in the tests it is an empty module.
    alias: {
      "server-only": fileURLToPath(new URL("./tests/server-only-stub.ts", import.meta.url)),
    },
  },
  test: {
    ...(report && {
      reporters: ["default", ["html", { outputDir: report, singleFile: true }]],
    }),
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["**/*.test.ts", "**/*.test.tsx"],
          exclude: [...shared.exclude, "**/*.int.test.ts"],
          environment: "node",
          env: shared.env,
        },
      },
      {
        extends: true,
        test: {
          // Real database (Docker): pnpm db:up before running.
          name: "integration",
          include: ["**/*.int.test.ts"],
          exclude: shared.exclude,
          environment: "node",
          env: shared.env,
          globalSetup: ["./tests/integration/global-setup.ts"],
          fileParallelism: false,
          testTimeout: 20_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
