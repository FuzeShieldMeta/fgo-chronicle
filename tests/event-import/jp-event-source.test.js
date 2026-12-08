import { describe, expect, it, vi } from "vitest";

import {
  fetchTextWithRetry,
  loadJpMasterMissionSource,
  parseAndValidateAtlasMasterMissionSource,
  parseAndValidateAtlasSource,
  parseAndValidateAtlasWarSource,
  parseIntegerSetting,
} from "../../scripts/lib/jp-event-source.mjs";

function atlasEvent(overrides = {}) {
  return {
    id: 1,
    type: "eventQuest",
    name: "Test event",
    startedAt: 1_700_000_000,
    endedAt: 1_700_086_400,
    warIds: [],
    rewards: [],
    missions: [],
    shop: [],
    lotteries: [],
    ...overrides,
  };
}

/** @param {string} body @param {{ok?: boolean, status?: number}} [options] */
function response(body, { ok = true, status = 200 } = {}) {
  return { ok, status, text: vi.fn().mockResolvedValue(body) };
}

describe("Atlas event source", () => {
  it("retries temporary failures and returns the first successful response", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        response("unavailable", { ok: false, status: 503 }),
      )
      .mockRejectedValueOnce(new Error("connection reset"))
      .mockResolvedValueOnce(response("[]"));
    const delayFn = vi.fn().mockResolvedValue(undefined);

    await expect(
      fetchTextWithRetry("https://example.test/events.json", {
        fetchFn,
        delayFn,
        timeoutSignal: () => undefined,
      }),
    ).resolves.toBe("[]");
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(delayFn.mock.calls).toEqual([[1_000], [2_000]]);
  });

  it("throws the final Atlas error after all retry attempts", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(response("failure", { ok: false, status: 502 }));

    await expect(
      fetchTextWithRetry("https://example.test/events.json", {
        fetchFn,
        delayFn: async () => undefined,
        timeoutSignal: () => undefined,
      }),
    ).rejects.toThrow("Atlas returned HTTP 502");
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("loads the configured Master Mission static export", async () => {
    const fetchFn = vi.fn().mockResolvedValue(response("[]"));

    await expect(
      loadJpMasterMissionSource(
        { masterMissionSourceFile: null },
        {
          env: {
            ATLAS_JP_MASTER_MISSION_EXPORT_URL:
              "https://example.test/master-missions.json",
          },
          fetchFn,
          delayFn: async () => undefined,
          timeoutSignal: () => undefined,
        },
      ),
    ).resolves.toBe("[]");
    expect(fetchFn).toHaveBeenCalledWith(
      "https://example.test/master-missions.json",
      expect.objectContaining({ headers: { accept: "application/json" } }),
    );
  });

  it("treats a request timeout as a retryable retrieval failure", async () => {
    const timeout = Object.assign(new Error("request timed out"), {
      name: "TimeoutError",
    });
    const fetchFn = vi.fn().mockRejectedValue(timeout);

    await expect(
      fetchTextWithRetry("https://example.test/events.json", {
        attempts: 1,
        fetchFn,
        timeoutSignal: () => undefined,
      }),
    ).rejects.toMatchObject({ name: "TimeoutError" });
  });

  it("rejects malformed JSON without treating it as an empty export", () => {
    expect(() => parseAndValidateAtlasSource("not json", 1)).toThrow(
      "Atlas returned invalid JSON",
    );
  });

  it("rejects exports below the configured safety minimum", () => {
    expect(() =>
      parseAndValidateAtlasSource(JSON.stringify([atlasEvent()]), 2),
    ).toThrow("The safety minimum is 2");
  });

  it("rejects duplicate Atlas event ids", () => {
    expect(() =>
      parseAndValidateAtlasSource(
        JSON.stringify([
          atlasEvent(),
          atlasEvent({ name: "Conflicting duplicate" }),
        ]),
        1,
      ),
    ).toThrow("duplicate event id: 1");
  });

  it("rejects an event that ends before it starts", () => {
    expect(() =>
      parseAndValidateAtlasSource(
        JSON.stringify([atlasEvent({ endedAt: 1_699_999_999 })]),
        1,
      ),
    ).toThrow("An Atlas event cannot end before it starts");
  });

  it("rejects an event export with a malformed nested reward", () => {
    expect(() =>
      parseAndValidateAtlasSource(
        JSON.stringify([
          atlasEvent({
            rewards: [
              {
                groupId: 1,
                point: 100,
                gifts: [{ id: 1, type: "item", num: 1 }],
              },
            ],
          }),
        ]),
        1,
      ),
    ).toThrow("objectId");
  });

  it("validates the Atlas war export and rejects duplicate war ids", () => {
    const war = { id: 9170, eventId: 80480, spots: [] };
    expect(parseAndValidateAtlasWarSource(JSON.stringify([war]), 1)).toEqual([
      war,
    ]);
    expect(() =>
      parseAndValidateAtlasWarSource(JSON.stringify([war, war]), 1),
    ).toThrow("duplicate war id: 9170");
  });

  it("validates Master Mission sets and rejects duplicate mission ids", () => {
    const mission = {
      id: 100,
      type: "limited",
      name: "Clear the chapter",
      detail: "Clear the chapter",
      startedAt: 1_700_000_000,
      endedAt: 1_700_086_400,
      gifts: [{ id: 1, type: "item", objectId: 2, num: 1 }],
      conds: [],
    };
    const set = {
      id: 20,
      startedAt: 1_700_000_000,
      endedAt: 1_700_086_400,
      closedAt: 1_700_086_400,
      missions: [mission],
    };

    expect(
      parseAndValidateAtlasMasterMissionSource(JSON.stringify([set]), 1),
    ).toEqual([set]);
    expect(() =>
      parseAndValidateAtlasMasterMissionSource(
        JSON.stringify([{ ...set, missions: [mission, mission] }]),
        1,
      ),
    ).toThrow("duplicate Master Mission id: 100");
  });

  it("rejects a war export with a malformed nested quest reward", () => {
    const war = {
      id: 9170,
      eventId: 80480,
      spots: [
        {
          quests: [
            {
              id: 94098701,
              name: "Section 1",
              openedAt: 1_700_000_000,
              flags: [],
              gifts: [{ id: 1, type: "item", objectId: 2 }],
            },
          ],
        },
      ],
    };

    expect(() =>
      parseAndValidateAtlasWarSource(JSON.stringify([war]), 1),
    ).toThrow("num");
  });

  it("rejects invalid integer settings", () => {
    expect(() =>
      parseIntegerSetting("NaN", {
        name: "JP_EVENT_SYNC_MIN_EXPORT_RECORDS",
        defaultValue: 1_000,
      }),
    ).toThrow("must be a positive integer");
    expect(() =>
      parseIntegerSetting("-1", {
        name: "JP_EVENT_SYNC_MAX_UPDATES",
        defaultValue: 25,
        allowZero: true,
      }),
    ).toThrow("must be a non-negative integer");
  });
});
