import superjson from "superjson";
import { describe, expect, it, vi } from "vitest";

import { appRouter } from "~/server/api/root";
import { createEmptyPlannerStatePayload } from "~/app/timeline/_lib/planner-state";

function createMockDb(isCurator = false) {
  return {
    user: {
      findUnique: vi.fn().mockResolvedValue({ isCurator }),
    },
    event: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(null),
      count: vi.fn().mockResolvedValue(0),
    },
    eventFamily: {
      findUnique: vi.fn().mockResolvedValue(null),
    },
    eventDateEvidence: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    banner: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    rewardDefinition: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    storyChapter: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    plannerState: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn(),
      updateManyAndReturn: vi.fn(),
    },
    curatorChange: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    $transaction: vi.fn(),
  };
}

function createAppCaller(
  role: "anonymous" | "user" | "curator",
  db = createMockDb(role === "curator"),
) {
  const session =
    role === "anonymous"
      ? null
      : {
          user: { id: `${role}-id` },
          expires: "2099-01-01T00:00:00.000Z",
        };
  return {
    db,
    caller: appRouter.createCaller({
      db: db as never,
      headers: new Headers(),
      session,
    }),
  };
}

describe("appRouter.createCaller auth & boundary checks", () => {
  it("allows public health check for anonymous callers", async () => {
    const { caller } = createAppCaller("anonymous");
    expect(await caller.health.check()).toEqual({ status: "ok" });
  });

  it("rejects anonymous callers on protected plannerState and curator routes with UNAUTHORIZED", async () => {
    const { caller, db } = createAppCaller("anonymous");
    await expect(caller.plannerState.get()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(
      caller.plannerState.save({
        payload: createEmptyPlannerStatePayload(),
        expectedRevision: null,
      }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      caller.curator.events({ search: "", page: 0 }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      caller.curator.save({
        targetKind: "EVENT",
        targetId: "event-1",
        expectedRevision: 0,
        reason: "Unauthorised attempt",
        values: null,
      }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(db.plannerState.findUnique).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("allows standard users on plannerState but rejects them on curator routes with FORBIDDEN", async () => {
    const { caller, db } = createAppCaller("user");
    expect(await caller.plannerState.get()).toBeNull();
    expect(db.plannerState.findUnique).toHaveBeenCalledOnce();

    await expect(
      caller.curator.events({ search: "", page: 0 }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller.curator.setBannerVisibility({
        bannerId: "banner-1",
        hidden: true,
        expectedUpdatedAt: new Date("2027-01-01T00:00:00.000Z"),
        reason: "Not a curator",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.event.findMany).not.toHaveBeenCalled();
  });

  it("allows curator sessions to query curator.events", async () => {
    const { caller, db } = createAppCaller("curator");
    expect(await caller.curator.events({ search: "", page: 0 })).toEqual({
      events: [],
      count: 0,
    });
    expect(db.event.findMany).toHaveBeenCalledOnce();
  });

  it("rejects out-of-range timeline windows and malformed planner payloads with BAD_REQUEST", async () => {
    const { caller } = createAppCaller("user");
    await expect(
      caller.timeline.list({
        from: new Date("2027-05-10T00:00:00.000Z"),
        to: new Date("2027-05-01T00:00:00.000Z"),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller.timeline.list({
        from: new Date("2027-01-01T00:00:00.000Z"),
        to: new Date("2032-01-01T00:00:00.000Z"),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller.plannerState.save({
        payload: { version: 999 } as never,
        expectedRevision: null,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("round-trips Date fields intact via SuperJSON", () => {
    const original = {
      startsAt: new Date("2027-07-04T04:00:00.000Z"),
      endsAt: new Date("2027-07-18T03:59:59.000Z"),
      nested: { updatedAt: new Date("2027-01-01T00:00:00.000Z") },
    };
    const roundTripped = superjson.deserialize<typeof original>(
      superjson.serialize(original),
    );
    expect(roundTripped.startsAt).toBeInstanceOf(Date);
    expect(roundTripped.startsAt.toISOString()).toBe(
      "2027-07-04T04:00:00.000Z",
    );
    expect(roundTripped.endsAt.toISOString()).toBe("2027-07-18T03:59:59.000Z");
    expect(roundTripped.nested.updatedAt.toISOString()).toBe(
      "2027-01-01T00:00:00.000Z",
    );
  });
});

describe("curator and banner router branch coverage", () => {
  it("exercises curator.banners visibility and search filters plus NOT_FOUND paths", async () => {
    const db = createMockDb(true);
    db.banner.findMany.mockResolvedValue([]);
    const { caller } = createAppCaller("curator", db);

    expect(
      await caller.curator.banners({
        visibility: "ALL",
        search: "",
        page: 0,
      }),
    ).toEqual({ rows: [], hasMore: false });
    expect(
      await caller.curator.banners({
        visibility: "HIDDEN",
        search: "Altria",
        page: 0,
      }),
    ).toEqual({ rows: [], hasMore: false });
    expect(
      await caller.curator.dateEvidence({ eventId: "ev-1", page: 0 }),
    ).toEqual([]);
    await expect(
      caller.curator.family({ id: "missing" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      caller.curator.previewFamilyName({
        familyId: "missing",
        name: "New Name",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(caller.curator.event({ id: "missing" })).rejects.toMatchObject(
      { code: "NOT_FOUND" },
    );
  });
});
