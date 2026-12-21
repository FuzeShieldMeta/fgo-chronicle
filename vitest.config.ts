import path from "node:path";

import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  oxc: { jsx: { runtime: "automatic" } },
  resolve: {
    alias: {
      "~": path.resolve(import.meta.dirname, "src"),
    },
  },
  ssr: {
    noExternal: ["next-auth"],
  },
  test: {
    environment: "node",
    sequence: {
      shuffle: true,
    },
    exclude: [
      ...configDefaults.exclude,
      ".stryker-tmp/**",
      "docs/local/**",
      "tests/e2e/**",
      "**/*-database.test.ts",
      "**/*-postgres.test.ts",
    ],
    env: {
      AUTH_GOOGLE_ID: "test-google-client",
      AUTH_GOOGLE_SECRET: "test-google-secret",
      DATABASE_URL: "postgresql://test:test@localhost:5432/fgo_chronicle_test",
      NODE_ENV: "test",
    },
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov", "json-summary"],
      reportsDirectory: "./coverage",
      include: [
        "src/app/timeline/_lib/**/*.ts",
        "src/shared/**/*.ts",
        "src/server/services/**/*.ts",
        "src/server/api/**/*.ts",
        "src/server/auth/**/*.ts",
      ],
      exclude: ["**/*.test.ts", "**/*.test.tsx", "**/*.d.ts", "**/types.ts"],
      thresholds: {
        "src/app/timeline/_lib/{summon-cost,summon-probability,summon-session,income-ledger,player-forecast,schedule-date,schedule-layout,wishlist,timeline-display-defaults,planner-change-markers,schedule-badges,reward-labels,paid-planner-state}.ts":
          {
            branches: 85,
            statements: 90,
          },
        "src/shared/{event-classification,banner-format,featured-servants,timeline-search}.ts":
          {
            branches: 85,
            statements: 90,
          },
        "src/server/api/routers/planner-state.ts": {
          branches: 80,
          statements: 85,
        },
        "src/server/services/{effective-schedule,public-reward-review,event-banner-sync,servant-image-sync}.ts":
          {
            branches: 75,
            statements: 80,
          },
      },
    },
  },
});
