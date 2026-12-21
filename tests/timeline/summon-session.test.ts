import { describe, expect, it } from "vitest";

import {
  createSummonSession,
  deleteSummonSession,
  duplicateSummonSession,
  loadSummonSessions,
  moveSummonSession,
  parseSummonSession,
  saveSummonSessions,
  setSummonSessionStatus,
  summonSessionsStorageKey,
  updateSummonSession,
  type SummonSessionDraft,
} from "~/app/timeline/_lib/summon-session";

const draft: SummonSessionDraft = {
  day: "2026-10-01",
  status: "PLANNED",
  banner: {
    id: "banner-1",
    name: "Target pickup",
    lineupKey: "banner-1:lineup-1",
  },
  target: {
    servantId: 1,
    name: "Target Servant",
    startingNp: 0,
    rate: 0.008,
    rateKind: "STANDARD_PRESET",
    rateEvidenceUrl: "https://example.com/rate",
    guaranteedEligible: true,
  },
  startingGuaranteedCount: 0,
  startingBonusCount: 0,
  spending: {
    multis: 10,
    quartzSingles: 0,
    tickets: 0,
    fragmentsConverted: 0,
  },
  result: null,
};

function session(id = "session-1", day = draft.day) {
  return createSummonSession(
    { ...draft, day },
    { id, now: "2026-09-10T00:00:00.000Z" },
  );
}

describe("summon session schema", () => {
  it("creates a versioned session with stable snapshots", () => {
    expect(session()).toMatchObject({
      id: "session-1",
      version: 1,
      day: "2026-10-01",
      status: "PLANNED",
      banner: { name: "Target pickup" },
      target: { name: "Target Servant", startingNp: 0, rate: 0.008 },
      createdAt: "2026-09-10T00:00:00.000Z",
      updatedAt: "2026-09-10T00:00:00.000Z",
    });
  });

  it("rejects invalid NP, rate, counters, and spending", () => {
    expect(
      parseSummonSession({
        ...session(),
        target: { ...session().target, startingNp: 6 },
      }),
    ).toBeNull();
    expect(
      parseSummonSession({
        ...session(),
        target: { ...session().target, rate: 0 },
      }),
    ).toBeNull();
    expect(
      parseSummonSession({ ...session(), startingGuaranteedCount: 330 }),
    ).toBeNull();
    expect(
      parseSummonSession({
        ...session(),
        spending: { ...session().spending, fragmentsConverted: 1 },
      }),
    ).toBeNull();
    expect(parseSummonSession({ ...session(), day: "2026-02-29" })).toBeNull();
    expect(parseSummonSession({ ...session(), day: "2026-02-30" })).toBeNull();
    expect(
      parseSummonSession({ ...session(), day: "2028-02-29" }),
    ).not.toBeNull();
  });
});

describe("summon session updates", () => {
  it("updates a session without changing its identity or creation time", () => {
    const updated = updateSummonSession(
      [session()],
      "session-1",
      { spending: { ...draft.spending, multis: 20 } },
      "2026-09-11T00:00:00.000Z",
    );

    expect(updated[0]).toMatchObject({
      id: "session-1",
      createdAt: "2026-09-10T00:00:00.000Z",
      updatedAt: "2026-09-11T00:00:00.000Z",
      spending: { multis: 20 },
    });
  });

  it("duplicates a session with a new identity and preserves muted state", () => {
    const mutedSource = createSummonSession(
      { ...draft, muted: true },
      { id: "session-muted", now: "2026-09-10T00:00:00.000Z" },
    );
    const duplicated = duplicateSummonSession([mutedSource], "session-muted", {
      id: "session-2",
      now: "2026-09-12T00:00:00.000Z",
    });

    expect(duplicated).toHaveLength(2);
    expect(duplicated[1]).toMatchObject({
      id: "session-2",
      day: "2026-10-01",
      muted: true,
      createdAt: "2026-09-12T00:00:00.000Z",
    });
  });

  it("moves, marks spent, and deletes a session", () => {
    const moved = moveSummonSession(
      [session()],
      "session-1",
      "2026-10-02",
      "2026-09-12T00:00:00.000Z",
    );
    const spent = setSummonSessionStatus(
      moved,
      "session-1",
      "SPENT",
      "2026-09-13T00:00:00.000Z",
    );

    expect(spent[0]).toMatchObject({ day: "2026-10-02", status: "SPENT" });
    expect(deleteSummonSession(spent, "session-1")).toEqual([]);
  });
});

describe("summon session storage", () => {
  it("round-trips valid sessions", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    } as unknown as Storage;

    saveSummonSessions(storage, [session()]);

    expect(loadSummonSessions(storage)).toEqual({
      sessions: [session()],
      warnings: [],
    });
    expect(values.has(summonSessionsStorageKey)).toBe(true);
  });

  it("keeps valid sessions when another saved record is invalid", () => {
    const valid = session();
    const storage = {
      getItem: () =>
        JSON.stringify({
          version: 1,
          sessions: [valid, { ...valid, id: "", day: "invalid" }],
        }),
    } as unknown as Storage;

    expect(loadSummonSessions(storage)).toEqual({
      sessions: [valid],
      warnings: ["One saved summon session could not be loaded."],
    });
  });

  it("reports an invalid storage envelope", () => {
    const storage = {
      getItem: () => JSON.stringify({ version: 2, sessions: [] }),
    } as unknown as Storage;

    expect(loadSummonSessions(storage)).toEqual({
      sessions: [],
      warnings: ["Saved summon sessions could not be loaded."],
    });
  });
});
