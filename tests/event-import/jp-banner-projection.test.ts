import { describe, expect, it, vi } from "vitest";
import { extractJpBannerSchedule } from "~/server/services/jp-banner-schedule";
import {
  previewJpBannerProjection,
  projectJpBannerPeriods,
  projectJpBannerBoundary,
} from "~/server/services/jp-banner-projection";
import { inventoryJpBannerAnnouncements } from "~/server/services/jp-banner-inventory";

const source = (period = "2024年10月1日 18:00～10月14日 03:59") =>
  extractJpBannerSchedule({
    sourceUrl: "https://news.fate-go.jp/2024/test_pu/",
    title: "テストピックアップ召喚",
    blocks: [`「テストピックアップ召喚」期間 ${period}`],
    images: [],
    summonContent: true,
    evidenceComplete: true,
  });
const html = (body: string) =>
  new Response(body, { headers: { "content-type": "text/html" } });

describe("reset-relative JP to NA projection preview", () => {
  it("preserves source facts while mapping launch and login-end boundaries separately", () => {
    const schedule = source();
    const result = previewJpBannerProjection(schedule, "SUMMON_CONTENT");
    expect(result).toMatchObject({
      status: "PROJECTED",
      jpAnchorDay: "2024-10-01",
      naAnchorDay: "2026-10-01",
      jpAnchorAt: "2024-09-30T15:00:00.000Z",
      naAnchorAt: "2026-10-01T04:00:00.000Z",
      publicationAllowed: false,
      confirmation: "PROJECTED_NOT_CONFIRMED",
    });
    expect(result.windows[0]).toMatchObject({
      sourceStartsAt: "2024-10-01T09:00:00.000Z",
      startOffsetMs: 0,
      projectedStartsAt: "2026-10-01T04:00:00.000Z",
      projectedEndsAt: "2026-10-14T03:59:00.000Z",
      startBoundary: { kind: "LAUNCH", clockOffsetMs: 0 },
      endBoundary: { kind: "LOGIN", clockOffsetMs: -60_000 },
    });
    expect(schedule.periods[0]!.startsAt).toBe("2024-10-01T09:00:00.000Z");
  });
  it.each([
    ["00:00", "2026-10-01T04:00:00.000Z", 0],
    ["18:00", "2026-10-01T04:00:00.000Z", 0],
    ["20:00", "2026-10-01T04:00:00.000Z", 0],
    ["21:00", "2026-10-01T07:00:00.000Z", 10_800_000],
  ])(
    "keeps %s relative to its standard launch boundary",
    (clock, start, offset) => {
      const result = previewJpBannerProjection(
        source(`2024年10月1日 ${clock}～10月2日 12:59`),
        "SUMMON_CONTENT",
      );
      expect(result.windows[0]).toMatchObject({
        projectedStartsAt: start,
        startOffsetMs: offset,
      });
    },
  );
  it.each(["03:59", "04:00", "07:00", "09:00", "10:00", "17:00"])(
    "retains but holds ambiguous start %s instead of inventing a transition",
    (clock) => {
      const schedule = source(`2024年10月1日 ${clock}～10月2日 12:59`);
      const before = JSON.stringify(schedule);
      const result = previewJpBannerProjection(schedule, "SUMMON_CONTENT");
      expect(result).toMatchObject({ status: "HELD", windows: [] });
      expect(result.issues).toContain("NONSTANDARD_JP_START_REQUIRES_REVIEW");
      expect(JSON.stringify(schedule)).toBe(before);
    },
  );
  it("preserves sibling calendar-day spacing and additional launch delays", () => {
    const periods = [
      source().periods[0]!,
      source("2024年10月5日 20:00～10月16日 12:59").periods[0]!,
    ];
    const result = projectJpBannerPeriods(periods, "2024-10-01", "2026-10-10");
    expect(result[0]!.projectedStartsAt).toBe("2026-10-10T04:00:00.000Z");
    expect(result[1]!.projectedStartsAt).toBe("2026-10-14T06:00:00.000Z");
    expect(result[1]!.startBoundary).toMatchObject({
      kind: "LAUNCH",
      calendarDayOffset: 4,
      clockOffsetMs: 7_200_000,
    });
  });
  it("does not project a normal child from an unresolved parent launch", () => {
    const schedule = source("2024年10月1日 09:00～10月5日 12:59");
    schedule.periods.push({
      ...source("2024年10月2日 18:00～10月4日 12:59").periods[0]!,
      scope: "LABELLED_SUMMON",
      evidenceHash: "child",
    });
    const result = previewJpBannerProjection(schedule, "SUMMON_CONTENT");
    expect(result).toMatchObject({
      status: "HELD",
      windows: [],
      unprojectedPeriodCount: 2,
    });
    expect(result.issues).toContain("NONSTANDARD_JP_START_REQUIRES_REVIEW");
  });
  it("uses the notice's standard 20:00 launch while retaining child delays", () => {
    const schedule = source("2024年10月1日 20:00～10月5日 12:59");
    schedule.periods.push({
      ...source("2024年10月2日 23:00～10月4日 12:59").periods[0]!,
      scope: "LABELLED_SUMMON",
      evidenceHash: "late-child",
    });
    const result = previewJpBannerProjection(schedule, "SUMMON_CONTENT");
    expect(result.launchHourJst).toBe(20);
    expect(result.windows[0]!.projectedStartsAt).toBe(
      "2026-10-01T04:00:00.000Z",
    );
    expect(result.windows[1]).toMatchObject({
      projectedStartsAt: "2026-10-02T07:00:00.000Z",
      startBoundary: { clockOffsetMs: 10_800_000 },
    });
  });
  it("shifts the anchor by calendar years, not a fixed 730 days", () => {
    const result = previewJpBannerProjection(
      source("2023年3月1日 18:00～3月2日 12:59"),
      "SUMMON_CONTENT",
    );
    expect(result.naAnchorDay).toBe("2025-03-01");
    expect(result.windows[0]!.projectedStartsAt).toBe(
      "2025-03-01T04:00:00.000Z",
    );
  });
  it("holds a Feb 29 anchor instead of silently clamping or rolling it", () => {
    const result = previewJpBannerProjection(
      source("2024年2月29日 18:00～3月2日 12:59"),
      "SUMMON_CONTENT",
    );
    expect(result).toMatchObject({
      status: "HELD",
      naAnchorDay: null,
      unprojectedPeriodCount: 1,
      windows: [],
    });
    expect(result.issues).toContain("UNSUPPORTED_CALENDAR_YEAR_SHIFT");
  });
  it("preserves source calendar-day offsets across leap day without forcing equal elapsed server hours", () => {
    const result = previewJpBannerProjection(
      source("2024年2月28日 18:00～3月1日 12:59"),
      "SUMMON_CONTENT",
    );
    expect(result.windows[0]).toMatchObject({
      projectedStartsAt: "2026-02-28T04:00:00.000Z",
      projectedEndsAt: "2026-03-02T03:59:00.000Z",
    });
  });
  it("keeps UTC transitions fixed while NZ display follows daylight saving", () => {
    const format = new Intl.DateTimeFormat("en-NZ", {
      timeZone: "Pacific/Auckland",
      hour: "2-digit",
      hourCycle: "h23",
    });
    for (const [month, hour] of [
      ["01", "17"],
      ["07", "16"],
    ]) {
      const result = previewJpBannerProjection(
        source(`2024年${month}月1日 18:00～${month}月2日 12:59`),
        "SUMMON_CONTENT",
      );
      expect(result.windows[0]!.projectedStartsAt).toBe(
        `2026-${month}-01T04:00:00.000Z`,
      );
      expect(
        format.format(new Date(result.windows[0]!.projectedStartsAt!)),
      ).toBe(hour);
    }
  });
  it("retains minutes before each end boundary and holds unknown end transitions", () => {
    const result = previewJpBannerProjection(
      source("2024年10月1日 18:00～10月2日 12:29"),
      "SUMMON_CONTENT",
    );
    expect(result.windows[0]).toMatchObject({
      projectedEndsAt: "2026-10-02T03:29:00.000Z",
      endBoundary: { kind: "MAINTENANCE", clockOffsetMs: -1_860_000 },
    });
    const held = previewJpBannerProjection(
      source("2024年10月1日 18:00～10月2日 20:59"),
      "SUMMON_CONTENT",
    );
    expect(held.windows[0]!.issues).toContain(
      "NONSTANDARD_JP_END_REQUIRES_REVIEW",
    );
  });
  it("holds a normalized reversed interval rather than extending it by a guessed day", () => {
    const result = previewJpBannerProjection(
      source("2024年10月1日 00:00～10月1日 12:59"),
      "SUMMON_CONTENT",
    );
    expect(result.windows[0]).toMatchObject({
      status: "HELD",
      projectedStartsAt: null,
      projectedEndsAt: null,
    });
    expect(result.windows[0]!.issues).toContain("PROJECTED_PERIOD_REVERSED");
  });
  it.each(["RESTRICTED_SUMMON_CONTENT", "NOT_RELEVANT", "UNRESOLVED"] as const)(
    "does not project %s notices",
    (kind) => {
      expect(previewJpBannerProjection(source(), kind)).toMatchObject({
        status: "HELD",
        windows: [],
        publicationAllowed: false,
      });
    },
  );
  it("holds missing or ambiguous notice anchors and retains source gaps", () => {
    const missing = source("2024年10月1日～10月14日");
    expect(
      previewJpBannerProjection(missing, "SUMMON_CONTENT").issues,
    ).toContain("NO_UNAMBIGUOUS_NOTICE_ANCHOR");
    const ambiguous = source();
    ambiguous.periods.push({
      ...ambiguous.periods[0]!,
      evidenceHash: "second-envelope",
    });
    expect(
      previewJpBannerProjection(ambiguous, "SUMMON_CONTENT").issues,
    ).toContain("NO_UNAMBIGUOUS_NOTICE_ANCHOR");
    const visual = source();
    visual.pendingEvidence.push("IMAGE_SCHEDULE_UNINTERPRETED");
    expect(
      previewJpBannerProjection(visual, "SUMMON_CONTENT").sourcePendingEvidence,
    ).toContain("IMAGE_SCHEDULE_UNINTERPRETED");
  });
  it("holds invalid child periods while leaving valid preview periods visible", () => {
    const schedule = source();
    schedule.periods.push({
      ...schedule.periods[0]!,
      scope: "LABELLED_SUMMON",
      evidenceHash: "invalid-child",
      issues: ["CONFLICTING_SUBJECT_PERIODS"],
    });
    const result = previewJpBannerProjection(schedule, "SUMMON_CONTENT");
    expect(result.status).toBe("PARTIAL");
    expect(result.windows[1]).toMatchObject({
      status: "HELD",
      projectedStartsAt: null,
      projectedEndsAt: null,
    });
    expect(result.unprojectedPeriodCount).toBe(1);
  });
  it("does not ignore an invalid second envelope to manufacture an unambiguous anchor", () => {
    const schedule = source();
    schedule.periods.push({
      ...schedule.periods[0]!,
      evidenceHash: "invalid-envelope",
      issues: ["TIME_MISSING"],
      startsAt: null,
    });
    expect(previewJpBannerProjection(schedule, "SUMMON_CONTENT")).toMatchObject(
      { status: "HELD", windows: [], jpAnchorDay: null },
    );
  });
  it("reports unsupported source periods without calling the preview a complete schedule", () => {
    const schedule = source();
    schedule.unparsedPeriods.push({
      context: "unsupported child dates",
      reason: "UNSUPPORTED_DATE_FORMAT",
    });
    expect(previewJpBannerProjection(schedule, "SUMMON_CONTENT")).toMatchObject(
      {
        scope: "NOTICE_PERIOD_TIMING_PREVIEW",
        scheduleCompleteness: "UNVERIFIED",
        unparsedSourcePeriodCount: 1,
        publicationAllowed: false,
      },
    );
  });
  it("does not accept date-only values, invalid dates, seconds or reversed times as precise source instants", () => {
    const period = source().periods[0]!;
    for (const startsAt of [
      "2024-10-01",
      "2024-02-30T09:00:00.000Z",
      "2024-10-01T09:00:30.000Z",
      "2025-10-01T09:00:00.000Z",
    ]) {
      expect(
        projectJpBannerPeriods(
          [{ ...period, startsAt }],
          "2024-10-01",
          "2026-10-01",
        )[0],
      ).toMatchObject({ status: "HELD", projectedStartsAt: null });
    }
    expect(() =>
      projectJpBannerPeriods([period], "2024-02-30", "2026-10-01"),
    ).toThrow();
  });
  it("holds a JST calendar overflow rather than projecting an epoch-based date", () => {
    expect(
      projectJpBannerBoundary(
        "2099-12-31T23:59:00.000Z",
        "2099-12-31",
        "2099-12-31",
        "START",
      ),
    ).toMatchObject({ projectedAt: null, issues: ["SOURCE_TIME_UNRESOLVED"] });
  });
  it("only opts in with article inspection and does not fetch a catalogue for projection", async () => {
    const index =
      '<ul class="list_news"><li><p class="title">テストピックアップ召喚</p><p class="date">2024.10.01</p><a href="/2024/test_pu/"></a></li></ul><div class="pager"></div>';
    const article =
      '<div class="article"><h2 class="title">テストピックアップ召喚</h2><p>「テストピックアップ召喚」期間 2024年10月1日 18:00～10月14日 03:59</p></div>';
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(index))
      .mockResolvedValueOnce(html(article));
    const report = await inventoryJpBannerAnnouncements(
      { pages: 1, inspect: 1, projectNa: true },
      { fetchFn },
    );
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(report).toMatchObject({
      status: "succeeded",
      counts: {
        projectedPeriodCandidates: 1,
        parsedBanners: 0,
        publishedBanners: 0,
      },
      servantCatalogue: { status: "NOT_REQUESTED" },
    });
    expect(report.articles[0]!.inspection!.naProjection).toMatchObject({
      status: "PROJECTED",
      publicationAllowed: false,
    });
    await expect(
      inventoryJpBannerAnnouncements({ projectNa: true }, { fetchFn }),
    ).rejects.toThrow();
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});
