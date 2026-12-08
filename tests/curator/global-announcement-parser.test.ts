import { describe, expect, it } from "vitest";
import {
  parsePublisherAnnouncement,
  publisherArticleUrl,
} from "~/server/services/global-announcement-parser";
import { GLOBAL_ANNOUNCEMENT_LIMITS } from "~/shared/global-reconciliation-config";

const url = "https://webview.fate-go.us/2026/1001_example/";
const retrieved = new Date("2026-10-04T12:00:00Z");
const article = (
  content: string,
) => `<html><head><title>Fallback</title></head><body>
<div class="title-box"><div class="title">Example &amp; news</div></div>
<div class="article">${content}</div></body></html>`;
const parse = (content: string) =>
  parsePublisherAnnouncement(article(content), url, retrieved);

describe("publisher announcement extraction", () => {
  it("recognises quoted summon titles followed by Period", () => {
    const report = parse(
      '<p>"Mystic Island Golden Rider Pickup Summon" Period:</p><p>2026-10-01 21:00 - 10-15 20:59 PDT (GMT -7)</p>',
    );
    expect(report.periods[0]).toMatchObject({
      kind: "SUMMON",
      startsAt: "2026-10-02T04:00:00.000Z",
      endsAt: "2026-10-16T03:59:00.000Z",
      issues: [],
    });
    expect(
      parse(
        '<p>"Golden Rider" Period:</p><p>2026-10-01 21:00 - 10-15 20:59 PDT</p>',
      ).periods[0]!.kind,
    ).toBe("OTHER");
  });
  it("expands a short chapter subject only through a unique quoted heading title", () => {
    const title = "Crystal Tower Chapter III: The Silver Horizon";
    const report = parsePublisherAnnouncement(
      `<title>[New Chapter] ${title}</title><div class="article">
      <p>"${title}" is here!</p><p>"Crystal Tower Chapter III" will be available for a limited time during 2026-10-01 01:00 - 10-15 20:59 PDT.</p></div>`,
      url,
      retrieved,
    );
    expect(report.periods[0]).toMatchObject({
      kind: "QUEST",
      subjectName: title,
      articleNameAllowed: false,
      issues: [],
    });
  });
  it("does not borrow a prerequisite's subtitle or infer one from the heading alone", () => {
    const title = "Crystal Tower Chapter III: The Silver Horizon";
    for (const heading of [title, "Other chapter"]) {
      const report = parsePublisherAnnouncement(
        `<title>${heading}</title><div class="article">
        ${heading === title ? "" : `<p>Requires clearing \"${title}\".</p>`}
        <p>"Crystal Tower Chapter III" Quest Availability: 2026-10-01 01:00 - 10-15 20:59 PDT.</p></div>`,
        url,
        retrieved,
      );
      expect(report.periods[0]!.subjectName).toBe("Crystal Tower Chapter III");
    }
  });
  it("leaves conflicting full chapter titles unresolved", () => {
    const titles = [
      "Crystal Tower Chapter III: East",
      "Crystal Tower Chapter III: West",
    ];
    const report = parsePublisherAnnouncement(
      `<title>${titles.join(" and ")}</title><div class="article">
      ${titles.map((title) => `<p>"${title}" is here!</p>`).join("")}
      <p>"Crystal Tower Chapter III" Quest Availability: 2026-10-01 01:00 - 10-15 20:59 PDT.</p></div>`,
      url,
      retrieved,
    );
    expect(report.periods[0]!.issues).toContain("AMBIGUOUS_QUEST_SUBJECT");
  });
  it("does not expand an overall subject from a numbered-part article", () => {
    const title = "Crystal Tower Chapter III: The Silver Horizon";
    const report = parsePublisherAnnouncement(
      `<title>[New Chapter] ${title} (Part 2)</title><div class="article">
      <p>"${title}" is here!</p><p>"Crystal Tower Chapter III" Quest Availability: 2026-10-01 01:00 - 10-15 20:59 PDT.</p></div>`,
      url,
      retrieved,
    );
    expect(report.periods[0]!.subjectName).toBe("Crystal Tower Chapter III");
    expect(
      parse(
        `<p>"${title} (Part 2)" Quest Availability: 2026-10-01 01:00 - 10-15 20:59 PDT.</p>`,
      ).periods[0]!.issues,
    ).toContain("UNSUPPORTED_QUEST_SUBSECTION");
  });
  it("keeps the named quest subject separate from prerequisite chapters", () => {
    const report = parse(`<p>Requires clearing Crystal Tower Chapter III.</p>
      <p>"Golden Mountain Chapter IV" Quest Availability: 2026-10-01 01:00 - 10-15 20:59 PDT</p>`);
    expect(report.periods[0]).toMatchObject({
      kind: "QUEST",
      subjectName: "Golden Mountain Chapter IV",
      articleNameAllowed: false,
      issues: [],
    });
  });
  it("extracts named permanent releases without borrowing a trailer end", () => {
    const report =
      parse(`<p>"Golden Mountain Chapter IV" Chapter Release Date: 2026-10-01 01:00 PDT</p>
      <p>Trailer Period: 2026-10-01 01:00 - 10-15 20:59 PDT</p>`);
    expect(report.periods[0]).toMatchObject({
      kind: "QUEST",
      subjectName: "Golden Mountain Chapter IV",
      endsAt: null,
      issues: [],
    });
    expect(report.periods[1]!.kind).toBe("OTHER");
  });
  it.each([
    "Quest Availability (Part 2)",
    "Chapter Availability: Section 7",
    "Raid Quest Availability",
  ])("leaves %s unresolved", (label) => {
    const report = parse(`<p>${label}: 2026-10-01 01:00 - 10-15 20:59 PDT</p>`);
    expect(report.periods[0]!.issues).toContain("UNSUPPORTED_QUEST_SUBSECTION");
  });
  it("does not infer a release from prose with multiple dates", () => {
    expect(
      parse(
        "<p>The Quest Release Date changed from 2026-10-01 01:00 PDT to 2026-10-02 01:00 PDT.</p>",
      ).periods,
    ).toHaveLength(0);
  });
  it("keeps article-wide identity off later campaign sections", () => {
    const report = parse(
      `<p>Campaign Period: 2026-10-01 01:00 - 10-15 20:59 PDT</p><p>Enhancement bonus</p><p>Campaign Period: 2026-10-01 01:00 - 10-07 20:59 PDT</p>`,
    );
    expect(report.periods.map((p) => p.articleNameAllowed)).toEqual([
      true,
      false,
    ]);
  });
  it("extracts the overall limited chapter window without treating its parts as the same release", () => {
    const report = parsePublisherAnnouncement(
      `<title>[New Chapter] Crystal Tower Chapter III</title><div class="article">
      <p>"Crystal Tower Chapter III" will be available for a limited time during 2026-10-01 01:00 - 10-15 20:59 PDT. It will be released in three parts.</p>
      <p>(Part 2)</p><p>2026-10-05 21:00 - 10-15 20:59 PDT</p></div>`,
      url,
      retrieved,
    );
    expect(report.periods[0]).toMatchObject({ kind: "QUEST", issues: [] });
    expect(report.periods[1]).toMatchObject({
      kind: "OTHER",
      issues: ["UNRESOLVED_PERIOD_CONTEXT"],
    });
  });
  it("does not mistake a servant's availability in chapter news for the chapter window", () => {
    const report = parsePublisherAnnouncement(
      `<title>[New Chapter] Crystal Tower Chapter III</title><div class="article"><p>"Golden Rider" will be available for a limited time during 2026-10-01 01:00 - 10-15 20:59 PDT.</p></div>`,
      url,
      retrieved,
    );
    expect(report.periods[0]!.kind).toBe("OTHER");
  });
  it("preserves a missing timezone on a release-only notice as an issue", () => {
    expect(
      parse("<p>Quest Release Date: 2026-10-01 01:00</p>").periods[0],
    ).toMatchObject({
      kind: "QUEST",
      startsAt: null,
      endsAt: null,
      issues: ["MISSING_TIMEZONE"],
    });
  });
  it("separates labelled event, summon, shop and maintenance periods", () => {
    const report = parse(
      [
        "Event Period",
        "Summon Period",
        "Exchange Period",
        "Maintenance Scheduled For",
      ]
        .map(
          (label) =>
            `<p><strong>${label}</strong>:<br>2026-10-01 01:00 - 10-15 20:59 PDT (GMT -7)</p>`,
        )
        .join(""),
    );
    expect(report.name).toBe("Example & news");
    expect(report.periods.map((period) => period.kind)).toEqual([
      "EVENT",
      "SUMMON",
      "SHOP",
      "MAINTENANCE",
    ]);
    for (const period of report.periods) {
      expect(period.startsAt).toBe("2026-10-01T08:00:00.000Z");
      expect(period.endsAt).toBe("2026-10-16T03:59:00.000Z");
      expect(period.startTimezone).toBe("PDT (GMT -7)");
      expect(period.issues).toEqual([]);
      expect(period.publicationAllowed).toBe(false);
      expect(period.context).toContain(period.rawPeriod);
    }
  });

  it("keeps explicit zones on both sides of a daylight-saving transition", () => {
    const period = parse(
      "<p>Summon Period: 2026-02-25 00:00 PST - 03-17 20:59 PDT</p>",
    ).periods[0]!;
    expect(period.startsAt).toBe("2026-02-25T08:00:00.000Z");
    expect(period.endsAt).toBe("2026-03-18T03:59:00.000Z");
    expect(period.startTimezone).toBe("PST");
    expect(period.endTimezone).toBe("PDT");
  });

  it.each([
    ["", "MISSING_TIMEZONE"],
    ["EST", "UNSUPPORTED_TIMEZONE"],
    ["GMT -7", "UNSUPPORTED_TIMEZONE"],
    ["UTC+09:00", "UNSUPPORTED_TIMEZONE"],
    ["PDT (GMT -8:00)", "UNSUPPORTED_TIMEZONE"],
    ["PDT (GMT -8)", "CONFLICTING_TIMEZONE_OFFSET"],
  ])("does not invent a timezone for %s", (zone, issue) => {
    const period = parse(
      `<p>Event Period: 2026-10-01 01:00 - 10-15 20:59 ${zone}</p>`,
    ).periods[0]!;
    expect(period.issues).toContain(issue);
    expect(period.startsAt).toBeNull();
    expect(period.endsAt).toBeNull();
  });

  it("retains partial and date-only boundaries without inventing midnight", () => {
    const period = parse("<p>Event Period: 2026-10-01 - 10-15 20:59 PDT</p>")
      .periods[0]!;
    expect(period.startsAt).toBeNull();
    expect(period.endsAt).toBe("2026-10-16T03:59:00.000Z");
    expect(period.issues).toContain("MISSING_BOUNDARY_TIME");
    expect(period.rawPeriod).toBe("2026-10-01 - 10-15 20:59 PDT");
  });

  it("rejects invalid calendars and does not guess an omitted new-year boundary", () => {
    expect(
      parse("<p>Event Period: 2026-02-30 01:00 - 03-01 20:59 PST</p>")
        .periods[0]!.issues,
    ).toContain("INVALID_CALENDAR_DATE");
    expect(
      parse("<p>Event Period: 2026-12-25 01:00 - 01-15 20:59 PST</p>")
        .periods[0]!.issues,
    ).toContain("INVALID_DATE_RANGE");
    expect(
      parse("<p>Event Period: 2026-12-25 01:00 - 2027-01-15 20:59 PST</p>")
        .periods[0]!.issues,
    ).toEqual([]);
  });

  it("ignores executable content and keeps unknown context unresolved", () => {
    const report =
      parse(`<script>Event Period: 2026-10-01 01:00 - 10-15 20:59 PDT</script>
      <style>.x { content: 'Event Period: 2026-10-01 01:00 - 10-15 20:59 PDT'; }</style>
      <p>2026-10-01 01:00 - 10-15 20:59 PDT</p>`);
    expect(report.periods).toHaveLength(1);
    expect(report.periods[0]!.kind).toBe("OTHER");
    expect(report.periods[0]!.issues).toContain("UNRESOLVED_PERIOD_CONTEXT");
    expect(report.periods[0]!.context).not.toContain("content:");
  });

  it("reports unsupported pages and retains source revisions", () => {
    const first = parse("<p>No machine-readable period</p>");
    expect(first.issues).toContain("NO_SUPPORTED_DATE_RANGES");
    const changed = parse("<p>Updated: no machine-readable period</p>");
    expect(first.contentHash).not.toBe(changed.contentHash);
    expect(first.sourceRecordId).toBe(changed.sourceRecordId);
    expect(first.sourceKind).toBe("PUBLISHER_ANNOUNCEMENT");
    expect(
      parsePublisherAnnouncement("<p>Outside article</p>", url, retrieved)
        .issues,
    ).toContain("MISSING_ARTICLE_CONTENT");
  });

  it("bounds article size before HTML parsing", () => {
    expect(() =>
      parsePublisherAnnouncement(
        "x".repeat(GLOBAL_ANNOUNCEMENT_LIMITS.maxBodyBytes + 1),
        url,
        retrieved,
      ),
    ).toThrow("body exceeds");
  });

  it("keeps unsupported formats visible alongside a supported period", () => {
    const report =
      parse(`<p>Event Period: 2026-10-01 01:00 - 10-15 20:59 PDT</p>
      <p>Exchange Period: October 1 through October 22</p>
      <p>Quest Release Date: 2026-10-04 21:00 PDT</p>`);
    expect(report.periods).toHaveLength(2);
    expect(report.issues).toContain("UNEXTRACTED_DATE_CONTEXT");
    expect(report.unsupportedDateContexts.join("\n")).toContain("October 22");
    expect(report.periods[1]).toMatchObject({
      kind: "QUEST",
      startsAt: "2026-10-05T04:00:00.000Z",
      endsAt: null,
      issues: [],
    });
  });

  it.each([
    "http://webview.fate-go.us/2026/1001_example/",
    "https://example.com/2026/1001_example/",
    "https://secret@webview.fate-go.us/2026/1001_example/",
    "https://webview.fate-go.us/2026/1001_example/?next=evil",
    "https://webview.fate-go.us/2026/1001_example/#fragment",
    "https://webview.fate-go.us/api/private",
  ])("rejects unsupported source URLs: %s", (value) => {
    expect(() => publisherArticleUrl(value)).toThrow();
  });
});
