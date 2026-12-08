import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../generated/prisma";
import { collectDailyGlobalSources } from "~/server/services/global-source-cron";
import {
  cronSourceAuthority,
  curatorSourceAuthority,
  requireSourceAuthority,
  type GlobalSourceAuthority,
} from "~/server/services/global-source-authority";
const secret = "test-cron-secret-value";
const request = (token = secret) =>
  new Request("https://example.test/api/cron/event-schedule", {
    headers: { authorization: `Bearer ${token}` },
  });
const database = {} as PrismaClient;
describe("daily Global collection authority and stages", () => {
  it("rejects bad credentials before running either collector", async () => {
    const collectAtlas = vi.fn(),
      collectPublisher = vi.fn();
    await expect(
      collectDailyGlobalSources(
        database,
        request("wrong"),
        secret,
        new Date(),
        { collectAtlas, collectPublisher },
      ),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(collectAtlas).not.toHaveBeenCalled();
    expect(collectPublisher).not.toHaveBeenCalled();
    expect(() => cronSourceAuthority(request(), undefined)).toThrow();
  });
  it("rejects forged and serialised capabilities", async () => {
    const authority = cronSourceAuthority(request(), secret);
    await expect(
      requireSourceAuthority(database, authority),
    ).resolves.toBeUndefined();
    for (const forged of [
      { kind: "CRON", actorId: "system:event-schedule-cron" },
      JSON.parse(JSON.stringify(authority)),
    ])
      await expect(
        requireSourceAuthority(database, forged as GlobalSourceAuthority),
      ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
  it("does not allow a curator actor string to impersonate cron", async () => {
    const user = { findUnique: vi.fn().mockResolvedValue(null) };
    await expect(
      requireSourceAuthority(
        { user } as unknown as PrismaClient,
        curatorSourceAuthority("system:event-schedule-cron"),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(user.findUnique).toHaveBeenCalled();
  });
  it("collects both sources with one verified authority and returns only counters", async () => {
    const collectAtlas = vi.fn().mockResolvedValue({
      inserted: 2,
      examined: 3,
      published: false,
      snapshot: "private",
    });
    const collectPublisher = vi.fn().mockResolvedValue({
      inserted: 1,
      examined: 4,
      coverageLimited: false,
      published: false,
    });
    const result = await collectDailyGlobalSources(
      database,
      request(),
      secret,
      new Date("2026-10-05T12:00:00Z"),
      { collectAtlas, collectPublisher },
    );
    expect(collectAtlas.mock.calls[0]![2]).toEqual({
      from: new Date("2026-08-06T00:00:00Z"),
      through: new Date("2026-10-04T23:59:59.999Z"),
    });
    expect(collectAtlas.mock.calls[1]![2]).toEqual({
      from: new Date("2026-10-05T00:00:00Z"),
      through: new Date("2027-01-02T00:00:00Z"),
    });
    expect(collectAtlas.mock.calls[0]![1]).toBe(
      collectPublisher.mock.calls[0]![1],
    );
    expect(JSON.stringify(result)).not.toContain("private");
    expect(result).toMatchObject({
      atlas: { status: "success" },
      publisher: { status: "success" },
      publication: "official-dates",
    });
  });
  it("still collects announcements if Atlas fails, without logging credentials", async () => {
    const log = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const collectPublisher = vi.fn().mockResolvedValue({
        inserted: 1,
        examined: 1,
        coverageLimited: true,
        published: false,
      });
      const result = await collectDailyGlobalSources(
        database,
        request(),
        secret,
        new Date(),
        {
          collectAtlas: vi
            .fn()
            .mockRejectedValue(
              new Error("postgresql://user:password@private.test"),
            ),
          collectPublisher,
        },
      );
      expect(collectPublisher).toHaveBeenCalledOnce();
      expect(result).toMatchObject({
        atlas: { status: "failed" },
        publisher: { status: "success", coverageLimited: true },
      });
      expect(JSON.stringify(log.mock.calls)).not.toContain("password");
    } finally {
      log.mockRestore();
    }
  });
});
