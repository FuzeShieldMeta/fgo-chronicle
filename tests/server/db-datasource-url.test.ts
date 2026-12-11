import { describe, expect, it, vi } from "vitest";

vi.mock("~/env", () => ({
  env: {
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://postgres:unused@127.0.0.1:5432/test",
  },
}));

vi.mock("../../generated/prisma", () => ({
  PrismaClient: class MockPrismaClient {},
}));

import { resolvePrismaDatasourceUrl } from "~/server/db";

describe("resolvePrismaDatasourceUrl", () => {
  it("bumps connection_limit=1 to 5 and sets pool_timeout=20", () => {
    const resolved = resolvePrismaDatasourceUrl(
      "postgresql://user:pass@pooler.example.com:6543/postgres?pgbouncer=true&connection_limit=1",
    );
    const parsed = new URL(resolved);

    expect(parsed.searchParams.get("pgbouncer")).toBe("true");
    expect(parsed.searchParams.get("connection_limit")).toBe("5");
    expect(parsed.searchParams.get("pool_timeout")).toBe("20");
  });

  it("preserves existing connection_limit>=5 and pool_timeout>=20", () => {
    const resolved = resolvePrismaDatasourceUrl(
      "postgresql://user:pass@pooler.example.com:6543/postgres?connection_limit=10&pool_timeout=30",
    );
    const parsed = new URL(resolved);

    expect(parsed.searchParams.get("connection_limit")).toBe("10");
    expect(parsed.searchParams.get("pool_timeout")).toBe("30");
  });

  it("does not add connection_limit when absent, while setting pool_timeout=20", () => {
    const resolved = resolvePrismaDatasourceUrl(
      "postgresql://user:pass@pooler.example.com:6543/postgres?sslmode=require",
    );
    const parsed = new URL(resolved);

    expect(parsed.searchParams.get("sslmode")).toBe("require");
    expect(parsed.searchParams.has("connection_limit")).toBe(false);
    expect(parsed.searchParams.get("pool_timeout")).toBe("20");
  });

  it("falls back to the raw string when URL parsing fails", () => {
    expect(resolvePrismaDatasourceUrl("not a valid url")).toBe(
      "not a valid url",
    );
  });
});
