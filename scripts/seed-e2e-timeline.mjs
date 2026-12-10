import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const EXAMPLE_PATH = path.resolve("data/timeline-events.example.json");

function shiftIso(value, offsetMs) {
  if (!value) return value;
  return new Date(new Date(value).getTime() + offsetMs).toISOString();
}

async function main() {
  const raw = await readFile(EXAMPLE_PATH, "utf8");
  const dataset = JSON.parse(raw);

  const earliestStart = Math.min(
    ...dataset.events.map((event) => new Date(event.startsAt).getTime()),
  );
  // Anchor the first sample event 2 days from today (04:00 UTC) so E2E tests
  // always render upcoming rails inside the initial timeline window.
  const now = new Date();
  const targetStart = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 2,
    4,
    0,
    0,
  );
  const offsetMs = targetStart - earliestStart;

  const shifted = {
    ...dataset,
    events: dataset.events.map((event) => ({
      ...event,
      startsAt: shiftIso(event.startsAt, offsetMs),
      endsAt: shiftIso(event.endsAt, offsetMs),
    })),
    rewardSources: dataset.rewardSources.map((source) => ({
      ...source,
      rewards: source.rewards.map((reward) => ({
        ...reward,
        expectedAt: shiftIso(reward.expectedAt, offsetMs),
      })),
    })),
  };

  const tempDir = await mkdtemp(path.join(os.tmpdir(), "fgo-e2e-seed-"));
  const tempFile = path.join(tempDir, "timeline-events.e2e.json");
  try {
    await writeFile(tempFile, JSON.stringify(shifted, null, 2), "utf8");
    execFileSync(
      process.execPath,
      [path.resolve("scripts/import-event-data.mjs"), tempFile],
      { stdio: "inherit" },
    );
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

await main();
