import { describe, expect, it, vi } from "vitest";
import { TRPCError } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { curatorRouter } from "~/server/api/routers/curator";

function database(curator = false) {
  return {
    user: { findUnique: vi.fn().mockResolvedValue({ isCurator: curator }) },
    event: {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
      findUnique: vi.fn(),
    },
    eventFamily: { findUnique: vi.fn() },
    curatorChange: { findMany: vi.fn().mockResolvedValue([]) },
    $transaction: vi.fn(),
  };
}
function caller(db: ReturnType<typeof database>, signedIn = true) {
  return curatorRouter.createCaller({
    db: db as never,
    headers: new Headers(),
    session: signedIn
      ? { user: { id: "account" }, expires: "2099-01-01" }
      : null,
  });
}
describe("curator access", () => {
  it.each([false, true])(
    "rejects all routes without curator access (signed in: %s)",
    async (signedIn) => {
      const db = database();
      const api = caller(db, signedIn);
      const code = signedIn ? "FORBIDDEN" : "UNAUTHORIZED";
      await expect(api.events({ search: "", page: 0 })).rejects.toMatchObject({
        code,
      });
      await expect(api.banners({ search: "", page: 0 })).rejects.toMatchObject({
        code,
      });
      await expect(
        api.setBannerVisibility({
          bannerId: "banner",
          hidden: true,
          expectedUpdatedAt: new Date("2027-01-01T00:00:00Z"),
          reason: "Outdated projection",
        }),
      ).rejects.toMatchObject({ code });
      await expect(api.event({ id: "event" })).rejects.toMatchObject({ code });
      await expect(
        api.history({ targetKind: "EVENT", targetId: "event", page: 0 }),
      ).rejects.toMatchObject({ code });
      await expect(
        api.save({
          targetKind: "EVENT",
          targetId: "event",
          expectedRevision: 0,
          reason: "test",
          values: null,
        }),
      ).rejects.toMatchObject({ code });
      await expect(
        api.review({
          eventId: "event",
          scope: "EVENT",
          snapshots: [
            {
              targetKind: "EVENT",
              targetId: "event",
              sourceHash: "a".repeat(64),
              effectiveHash: "b".repeat(64),
            },
          ],
        }),
      ).rejects.toMatchObject({ code });
      await expect(api.family({ id: "family" })).rejects.toMatchObject({
        code,
      });
      await expect(
        api.previewFamilyName({ familyId: "family", name: "New name" }),
      ).rejects.toMatchObject({ code });
      await expect(
        api.publishFamilyName({
          familyId: "family",
          name: "New name",
          fingerprint: "a".repeat(64),
          reason: "Checked name",
        }),
      ).rejects.toMatchObject({ code });
      expect(db.eventFamily.findUnique).not.toHaveBeenCalled();
      expect(db.event.findMany).not.toHaveBeenCalled();
      expect(db.curatorChange.findMany).not.toHaveBeenCalled();
      expect(db.$transaction).not.toHaveBeenCalled();
    },
  );
  it("checks the database role on each request and honours revocation", async () => {
    const db = database(true);
    const api = caller(db);
    await expect(api.events({ search: "", page: 0 })).resolves.toEqual({
      events: [],
      count: 0,
    });
    db.user.findUnique.mockResolvedValue({ isCurator: false });
    await expect(api.events({ search: "", page: 0 })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(db.event.findMany).toHaveBeenCalledOnce();
  });
  it("fails closed without exposing a database error when role lookup fails", async () => {
    const db = database();
    db.user.findUnique.mockRejectedValue(
      new Error("private database URL and credentials"),
    );
    await expect(
      caller(db).events({ search: "", page: 0 }),
    ).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: "Curator access could not be checked.",
    });
    expect(db.event.findMany).not.toHaveBeenCalled();
  });
  it("does not accept ownership or privilege fields from clients", async () => {
    const db = database(true);
    await expect(
      caller(db).events({ search: "", page: 0, isCurator: true } as never),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller(db).save({
        targetKind: "EVENT",
        targetId: "event",
        expectedRevision: 0,
        reason: "test",
        values: null,
        actorId: "another-user",
      } as never),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it.each(["events", "event", "history", "save", "review"] as const)(
    "hides unexpected errors from %s",
    async (route) => {
      const db = database(true);
      const privateMessage =
        "private database URL, credentials and table details";
      db.event.findMany.mockRejectedValue(new Error(privateMessage));
      db.event.findUnique.mockRejectedValue(new Error(privateMessage));
      db.curatorChange.findMany.mockRejectedValue(new Error(privateMessage));
      db.$transaction.mockRejectedValue(new Error(privateMessage));
      const api = caller(db);
      const requests = {
        events: () => api.events({ search: "", page: 0 }),
        event: () => api.event({ id: "event" }),
        history: () => api.history({ targetKind: "EVENT", targetId: "event" }),
        save: () =>
          api.save({
            targetKind: "EVENT",
            targetId: "event",
            expectedRevision: 0,
            reason: "test",
            values: null,
          }),
        review: () =>
          api.review({
            eventId: "event",
            scope: "EVENT",
            snapshots: [
              {
                targetKind: "EVENT",
                targetId: "event",
                sourceHash: "a".repeat(64),
                effectiveHash: "b".repeat(64),
              },
            ],
          }),
      };
      const error: unknown = await requests[route]().catch(
        (value: unknown) => value,
      );
      expect(error).toMatchObject({
        code: "INTERNAL_SERVER_ERROR",
        message: "Could not complete the curator request. Try again.",
        cause: undefined,
      });
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).stack).not.toContain(privateMessage);
    },
  );
  it.each(["CONFLICT", "FORBIDDEN", "BAD_REQUEST", "NOT_FOUND"] as const)(
    "preserves expected %s errors",
    async (code) => {
      const db = database(true);
      db.$transaction.mockRejectedValue(
        new TRPCError({ code, message: "Expected curator error" }),
      );
      await expect(
        caller(db).save({
          targetKind: "EVENT",
          targetId: "event",
          expectedRevision: 0,
          reason: "test",
          values: null,
        }),
      ).rejects.toMatchObject({ code, message: "Expected curator error" });
    },
  );
  it("does not include private errors in HTTP responses", async () => {
    const db = database(true);
    db.event.findMany.mockRejectedValue(
      new Error("private credentials and SQL statement"),
    );
    const response = await fetchRequestHandler({
      endpoint: "/api/trpc",
      router: curatorRouter,
      req: new Request(
        "http://localhost/api/trpc/events?input=" +
          encodeURIComponent(JSON.stringify({ json: { search: "", page: 0 } })),
      ),
      createContext: () => ({
        db: db as never,
        headers: new Headers(),
        session: { user: { id: "account" }, expires: "2099-01-01" },
      }),
    });
    const body = await response.text();
    expect(response.status).toBe(500);
    expect(body).toContain(
      "Could not complete the curator request. Try again.",
    );
    expect(body).not.toContain("private credentials");
    expect(body).not.toContain("SQL statement");
  });
});
