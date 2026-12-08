import { expect, it, vi } from "vitest";
import type { Prisma, PrismaClient } from "../../../generated/prisma";
import { getGlobalCandidateQueue } from "./global-candidate-queue";

it("keeps compensation evidence out of the event-date review queue", async () => {
  const findMany = vi
    .fn<
      (input: {
        where?: Prisma.GlobalEventCandidateWhereInput;
      }) => Promise<unknown[]>
    >()
    .mockResolvedValue([]);
  const count = vi
    .fn<
      (input: {
        where?: Prisma.GlobalEventCandidateWhereInput;
      }) => Promise<number>
    >()
    .mockResolvedValue(0);
  await getGlobalCandidateQueue(
    { globalEventCandidate: { findMany, count } } as unknown as PrismaClient,
    {},
  );
  expect(findMany.mock.calls[0]![0].where?.NOT).toEqual({
    sourceRecordId: { endsWith: ":maintenance" },
  });
  expect(count.mock.calls[0]![0].where).toEqual(
    findMany.mock.calls[0]![0].where,
  );
});
