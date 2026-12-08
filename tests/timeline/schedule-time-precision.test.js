import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { parseEventDataset } from "../../scripts/lib/event-dataset.mjs";

async function readExample() {
  const contents = await readFile(
    new URL("../../data/timeline-events.example.json", import.meta.url),
    "utf8",
  );
  return JSON.parse(contents);
}

describe("schedule time precision", () => {
  it("preserves explicitly exact Atlas event timestamps", async () => {
    const dataset = parseEventDataset(await readExample());

    expect(dataset.events).not.toHaveLength(0);
    expect(
      dataset.events.every(
        ({ startsAtPrecision, endsAtPrecision }) =>
          startsAtPrecision === "EXACT" && endsAtPrecision === "EXACT",
      ),
    ).toBe(true);
  });

  it("rejects an event that does not declare its time precision", async () => {
    const input = await readExample();
    delete input.events[0].startsAtPrecision;

    expect(() => parseEventDataset(input)).toThrow();
  });

  it("rejects end precision when the event has no end time", async () => {
    const input = await readExample();
    input.events[0].endsAt = null;
    input.events[0].endsAtPrecision = "EXACT";

    expect(() => parseEventDataset(input)).toThrow(
      "cannot have end-time precision",
    );
  });
});
