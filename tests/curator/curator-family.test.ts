import { describe, expect, it, vi } from "vitest";
import {
  previewFamilyName,
  type CuratorFamily,
} from "~/server/services/curator-family";
import { effectiveFamily } from "~/server/services/effective-schedule";
import { timelineRouter } from "~/server/api/routers/timeline";

const date = new Date("2026-01-01");
const family: CuratorFamily = {
  id: "family",
  sourceKey: "qa:family",
  name: "Imported family",
  artworkUrl: null,
  artworkAlt: null,
  artworkSourceUrl: null,
  artworkReviewedAt: null,
  createdAt: date,
  updatedAt: date,
  curation: null,
  events: [{ id: "event" }],
  banners: [{ id: "banner" }],
};
const corrected = {
  ...family,
  curation: {
    familyId: family.id,
    active: true,
    revision: 1,
    name: "Corrected family",
    updatedAt: date,
  },
};
describe("family-name previews", () => {
  it("uses only relevant source, revision and membership values", () => {
    const preview = previewFamilyName(family, "Global family");
    expect(preview).toMatchObject({
      currentName: family.name,
      nextName: "Global family",
      eventIds: ["event"],
      bannerIds: ["banner"],
    });
    expect(
      previewFamilyName({ ...family, updatedAt: new Date() }, "Global family"),
    ).toEqual(preview);
    for (const changed of [
      { ...family, name: "Changed import" },
      { ...family, events: [] },
      { ...corrected },
    ]) {
      expect(previewFamilyName(changed, "Global family").fingerprint).not.toBe(
        preview.fingerprint,
      );
    }
    expect(previewFamilyName(family, "Another name").fingerprint).not.toBe(
      preview.fingerprint,
    );
  });
  it("resets to the latest source name and strips private correction fields", () => {
    expect(previewFamilyName(corrected, null)).toMatchObject({
      currentName: "Corrected family",
      nextName: "Imported family",
      reset: true,
    });
    expect(effectiveFamily(corrected).name).toBe("Corrected family");
    expect(effectiveFamily(corrected)).not.toHaveProperty("curation");
  });
  it("shows corrected family names in public event and banner data without changing member names", async () => {
    const event = {
      id: "event",
      name: "Event name",
      startsAt: date,
      endsAt: new Date("2026-01-10"),
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      status: "PROJECTED",
      updatedAt: date,
      type: "MAIN_EVENT",
      lastSyncedAt: null,
      curation: null,
    };
    const banner = {
      id: "banner",
      name: "Banner name",
      startsAt: date,
      endsAt: new Date("2026-01-10"),
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      status: "OFFICIAL",
      updatedAt: date,
    };
    const publicFamily = { ...corrected, events: [event], banners: [banner] };
    const db = {
      event: {
        findMany: vi
          .fn()
          .mockResolvedValue([{ ...event, family: publicFamily }]),
        findUnique: vi.fn().mockResolvedValue({
          ...event,
          family: publicFamily,
          rewardSources: [],
        }),
      },
      banner: {
        findMany: vi
          .fn()
          .mockResolvedValue([{ ...banner, family: publicFamily }]),
        findUnique: vi.fn().mockResolvedValue({
          ...banner,
          family: publicFamily,
          featured: [],
          summonLineups: [],
        }),
      },
    };
    const api = timelineRouter.createCaller({
      db: db as never,
      headers: new Headers(),
      session: null,
    });
    const entries = await api.list({ from: date, to: new Date("2026-01-31") });
    expect(entries.map((entry) => entry.name)).toEqual([
      "Banner name",
      "Event name",
    ]);
    for (const entry of entries) {
      expect(entry.family?.name).toBe("Corrected family");
      expect(entry.family).not.toHaveProperty("curation");
    }
    for (const kind of ["EVENT", "BANNER"] as const) {
      const detail = await api.details({
        kind,
        id: kind === "EVENT" ? event.id : banner.id,
      });
      expect(detail.family?.name).toBe("Corrected family");
      expect(detail.family).not.toHaveProperty("curation");
    }
  });
});
