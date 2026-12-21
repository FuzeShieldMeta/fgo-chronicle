import { configDefaults, defineConfig } from "vitest/config";
import base from "./vitest.config.ts";

const disposableDatabase =
  "postgresql://postgres:curator-test-only@127.0.0.1:55433/fgo_curator_qa";
if (process.env.CURATOR_QA_DATABASE_URL !== disposableDatabase)
  throw new Error(
    "Set CURATOR_QA_DATABASE_URL to the documented disposable local database before running integration tests. Application DATABASE_URL is never used.",
  );

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    exclude: [...configDefaults.exclude],
    include: [
      "tests/curator/maintenance-compensation-database.test.ts",
      "tests/event-import/banner-import-database.test.ts",
      "tests/timeline/planner-state-database.test.ts",
      "tests/importer/jp-banner-discovery-postgres.test.ts",
      "tests/importer/jp-banner-url-postgres.test.ts",
      "tests/importer/jp-event-boundaries-postgres.test.ts",
    ],
    maxWorkers: 1,
    sequence: {
      shuffle: false,
    },
  },
});
