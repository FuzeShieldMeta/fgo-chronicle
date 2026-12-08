import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import {
  parseApprovedEventDataset,
  parseEventDataset,
} from "../../scripts/lib/event-dataset.mjs";
import { selectEventReviewDataset } from "../../scripts/prepare-event-review.mjs";

async function readFixture() {
  const contents = await readFile(
    new URL("../../data/timeline-events.example.json", import.meta.url),
    "utf8",
  );

  return JSON.parse(contents);
}

describe("event dataset", () => {
  it("defaults legacy reward date bases and validates explicit relationships", async () => {
    const fixture = await readFixture();
    expect(
      parseEventDataset(fixture).rewardSources[0]?.rewards[0]?.dateBasis,
    ).toBe("UNKNOWN");
    for (const basis of [
      "EVENT_END",
      "START_RELATIVE",
      "ABSOLUTE",
      "UNKNOWN",
    ]) {
      fixture.rewardSources[0].rewards[0].dateBasis = basis;
      expect(
        parseEventDataset(fixture).rewardSources[0]?.rewards[0]?.dateBasis,
      ).toBe(basis);
    }
    fixture.rewardSources[0].rewards[0].dateBasis = "SAME_TIMESTAMP";
    expect(() => parseEventDataset(fixture)).toThrow();
  });
  it("accepts the reviewed real-world fixture", async () => {
    const dataset = parseApprovedEventDataset(await readFixture());

    expect(dataset.families[0]?.name).toContain("Dancing Dragon Castle");
    expect(dataset.rewardSources).toHaveLength(10);
    expect(
      dataset.rewardSources.every(
        ({ evidenceUrl, rewards }) =>
          evidenceUrl.startsWith("https://api.atlasacademy.io/") &&
          rewards.length > 0,
      ),
    ).toBe(true);
  });

  it("rejects a reward source that refers to an unknown event", async () => {
    const dataset = await readFixture();
    dataset.rewardSources[0].eventSourceKey = "missing-event";

    expect(() => parseEventDataset(dataset)).toThrow(
      "Unknown event: missing-event",
    );
  });

  it("accepts a reward source linked to an event already in the database", async () => {
    const dataset = await readFixture();
    const rewardSource = dataset.rewardSources[0];
    rewardSource.eventSourceKey = null;
    rewardSource.externalEventSourceKey = "atlas:JP:event:80502:projection:NA";

    expect(() => parseEventDataset(dataset)).not.toThrow();
  });

  it("rejects a reward source with two event references", async () => {
    const dataset = await readFixture();
    dataset.rewardSources[0].externalEventSourceKey =
      "atlas:JP:event:80502:projection:NA";

    expect(() => parseEventDataset(dataset)).toThrow(
      "cannot use both an in-dataset event and an external event reference",
    );
  });

  it("rejects duplicate reward-definition keys within one reward source", async () => {
    const dataset = await readFixture();
    const rewardSource = dataset.rewardSources[0];
    if (!rewardSource) throw new Error("The fixture has no reward source.");
    const reward = rewardSource.rewards[0];
    if (!reward) throw new Error("The reward source is empty.");
    rewardSource.rewards.push({ ...reward });

    expect(() => parseEventDataset(dataset)).toThrow(
      "Duplicate reward source key",
    );
  });

  it("prevents unreviewed candidates from reaching the database", async () => {
    const dataset = await readFixture();
    dataset.review = {
      status: "NEEDS_REVIEW",
      reviewedAt: null,
      note: null,
    };

    expect(() => parseApprovedEventDataset(dataset)).toThrow(
      "requires review before database import",
    );
  });

  it("prepares an approved subset without marking rewards reviewed", async () => {
    const dataset = await readFixture();
    dataset.review = {
      status: "NEEDS_REVIEW",
      reviewedAt: null,
      note: null,
    };
    const eventSourceKey = dataset.events[0].sourceKey;
    const selected = selectEventReviewDataset(dataset, [eventSourceKey], {
      approve: true,
      now: () => new Date("2026-09-06T00:00:00.000Z"),
    });

    expect(selected.review.status).toBe("APPROVED");
    expect(selected.events).toHaveLength(1);
    expect(
      selected.rewardSources
        .flatMap(({ rewards }) => rewards)
        .every(({ reviewedAt }) => reviewedAt === null),
    ).toBe(true);
  });
});
