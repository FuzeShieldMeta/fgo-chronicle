import { Prisma } from "../../generated/prisma/index.js";
import { describe, expect, it, vi } from "vitest";

import { createEmptyPlannerStatePayload } from "~/app/timeline/_lib/planner-state";
import { plannerStateRouter } from "~/server/api/routers/planner-state";

function createDatabaseMock() {
  return {
    plannerState: {
      findUnique: vi.fn(),
      create: vi.fn(),
      updateManyAndReturn: vi.fn(),
    },
  };
}

function createCaller(
  database: ReturnType<typeof createDatabaseMock>,
  signedIn = true,
) {
  return plannerStateRouter.createCaller({
    db: database as never,
    headers: new Headers(),
    session: signedIn
      ? {
          expires: "2099-01-01T00:00:00.000Z",
          user: { id: "user-1", name: "Master", email: "m@example.com" },
        }
      : null,
  });
}

const payload = createEmptyPlannerStatePayload();
const updatedAt = new Date("2026-09-11T00:00:00Z");

describe("plannerStateRouter", () => {
  it("rejects anonymous access", async () => {
    await expect(
      createCaller(createDatabaseMock(), false).get(),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("returns a validated cloud snapshot", async () => {
    const database = createDatabaseMock();
    database.plannerState.findUnique.mockResolvedValue({
      userId: "user-1",
      payload,
      revision: 2,
      updatedAt,
    });

    const result = await createCaller(database).get();
    expect(result).toEqual({
      payload,
      revision: 2,
      updatedAt,
    });
    expect(result).not.toHaveProperty("userId");
    const findCall = database.plannerState.findUnique.mock.calls[0]?.[0] as
      { where?: { userId?: string } } | undefined;
    expect(findCall?.where).toEqual({ userId: "user-1" });
  });

  it("creates the first snapshot for the authenticated user", async () => {
    const database = createDatabaseMock();
    database.plannerState.create.mockResolvedValue({
      userId: "user-1",
      payload,
      revision: 1,
      updatedAt,
    });

    await expect(
      createCaller(database).save({ payload, expectedRevision: null }),
    ).resolves.toMatchObject({ revision: 1, payload });
    const createCall = database.plannerState.create.mock.calls[0]?.[0] as
      { data?: { userId?: string } } | undefined;
    expect(createCall?.data?.userId).toBe("user-1");
  });

  it("converts a concurrent first create into a conflict", async () => {
    const database = createDatabaseMock();
    database.plannerState.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("duplicate", {
        code: "P2002",
        clientVersion: "6.19.3",
      }),
    );

    await expect(
      createCaller(database).save({ payload, expectedRevision: null }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("updates and returns the row changed by the conditional write", async () => {
    const database = createDatabaseMock();
    database.plannerState.updateManyAndReturn.mockResolvedValue([
      { userId: "user-1", payload, revision: 4, updatedAt },
    ]);

    await expect(
      createCaller(database).save({ payload, expectedRevision: 3 }),
    ).resolves.toMatchObject({ revision: 4, payload });
    expect(database.plannerState.updateManyAndReturn).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "user-1", revision: 3 } }),
    );
  });

  it("reports a stale revision as a conflict", async () => {
    const database = createDatabaseMock();
    database.plannerState.updateManyAndReturn.mockResolvedValue([]);

    await expect(
      createCaller(database).save({ payload, expectedRevision: 3 }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
