import { describe, expect, it } from "vitest";
import {
  buildJpCampaignProof,
  parseJpCampaignArticle,
  verifiedJpCampaignAlias,
  jpCampaignArticleUrl,
  jpExchangePeriod,
} from "~/server/services/global-jp-campaign-identity";
import { matchAnnouncementEvent } from "~/server/services/global-announcement-match";
import type { AnnouncementPeriod } from "~/server/services/global-announcement-parser";

const url = "https://news.fate-go.jp/2024/example_campaign/";
const body =
  "<title>【期間限定】「4000万DL突破キャンペーン」開催！</title><p>◆「記念チケット」交換期間◆<br>2024年10月6日(日) 18:00～11月15日(金) 12:59まで</p>";
const page = {
  pageId: 123,
  revisionId: 456,
  title: "40M Downloads Campaign",
  wikitext: `{{EventHeaderJP|pagename=40M Downloads Campaign|type=campaign|link=${url}|start=October 4, 2024 18:00|end=November 30, 2024 23:59}}\n*'''Selector Duration:''' October 6, 2024 18:00 ~ November 15, 2024 12:59 JST`,
};
const event = {
  id: "overall",
  sourceKey: "fandom:JP:page:123:projection:NA",
  sourceRegion: "JP",
  type: "CAMPAIGN",
  sourceStartsAt: new Date("2024-10-04T09:00:00Z"),
  sourceEndsAt: new Date("2024-11-30T14:59:00Z"),
};
const record = {
  id: 80001,
  name: "4000万DL突破キャンペーン",
  type: "eventQuest",
  warIds: [],
  embeddedIds: ["shop:80001001"],
  startedAt: Date.parse("2024-10-06T09:00:00Z") / 1000,
  endedAt: Date.parse("2024-11-15T03:59:59Z") / 1000,
};
const atlas = {
  sourceKind: "GLOBAL_GAME_DATA",
  sourceRecordId: "80001",
  sourceUrl: "https://api.atlasacademy.io/nice/NA/event/80001",
  assessmentHash: "a".repeat(64),
  targetEventId: "exchange",
  reasons: [],
  snapshot: {
    sourceRecordId: 80001,
    identity: "ASSOCIATED",
    reasons: [],
    targetEventId: "exchange",
    projectedSourceKey: "atlas:JP:event:80001:projection:NA",
    eventType: "CAMPAIGN",
    sourceType: "eventQuest",
    globalName: "35 Million Downloads Campaign",
    warIds: [],
    embeddedIds: record.embeddedIds,
    jpEvidence: { record },
    evidence: {
      sourceKind: "GLOBAL_GAME_DATA",
      sourceRegion: "NA",
      sourceRecordId: "80001",
      url: "https://api.atlasacademy.io/nice/NA/event/80001",
    },
  },
};
const article = parseJpCampaignArticle(body, url);

describe("official JP campaign bridge", () => {
  it("verifies the explicit source link, original title and exchange period", () => {
    const proof = buildJpCampaignProof(page, article, event, [atlas]);
    expect(proof).not.toBeNull();
    expect(verifiedJpCampaignAlias(proof, event, atlas)).toBe(
      "35 Million Downloads Campaign",
    );
    expect(
      buildJpCampaignProof(page, article, event, [
        {
          ...atlas,
          snapshot: {
            ...atlas.snapshot,
            jpEvidence: {
              record: {
                ...record,
                name: "Translated campaign title",
                originalName: record.name,
              },
            },
          },
        },
      ]),
    ).not.toBeNull();
  });
  it("rejects name similarity, timing differences, changed assessments and missing source links", () => {
    const proof = buildJpCampaignProof(page, article, event, [atlas])!;
    expect(
      verifiedJpCampaignAlias(proof, event, {
        ...atlas,
        assessmentHash: "b".repeat(64),
      }),
    ).toBeNull();
    expect(
      verifiedJpCampaignAlias(
        proof,
        { ...event, sourceKey: "fandom:JP:page:124:projection:NA" },
        atlas,
      ),
    ).toBeNull();
    expect(
      buildJpCampaignProof(
        page,
        parseJpCampaignArticle(body.replace("4000万", "4000 万"), url),
        event,
        [atlas],
      ),
    ).toBeNull();
    expect(
      buildJpCampaignProof(
        page,
        parseJpCampaignArticle(body.replace("12:59", "13:00"), url),
        event,
        [atlas],
      ),
    ).toBeNull();
    expect(
      buildJpCampaignProof(
        {
          ...page,
          wikitext: page.wikitext.replace(
            url,
            "https://example.test/2024/campaign/",
          ),
        },
        article,
        event,
        [atlas],
      ),
    ).toBeNull();
    expect(
      buildJpCampaignProof(
        {
          ...page,
          wikitext:
            page.wikitext.split("\n")[0] +
            "\n<nowiki>" +
            page.wikitext.split("\n")[1] +
            "</nowiki>",
        },
        article,
        event,
        [atlas],
      ),
    ).toBeNull();
  });
  it("refuses multiple Atlas identities but accepts repeated evidence for one identity", () => {
    expect(
      buildJpCampaignProof(page, article, event, [
        atlas,
        {
          ...atlas,
          sourceRecordId: "80002",
          snapshot: {
            ...atlas.snapshot,
            sourceRecordId: 80002,
            projectedSourceKey: "atlas:JP:event:80002:projection:NA",
            jpEvidence: { record: { ...record, id: 80002 } },
            evidence: {
              ...atlas.snapshot.evidence,
              sourceRecordId: "80002",
              url: "https://api.atlasacademy.io/nice/NA/event/80002",
            },
          },
          sourceUrl: "https://api.atlasacademy.io/nice/NA/event/80002",
        },
      ]),
    ).toBeNull();
    expect(
      buildJpCampaignProof(
        {
          ...page,
          wikitext: page.wikitext + "\n" + page.wikitext.split("\n")[1],
        },
        article,
        event,
        [atlas],
      ),
    ).not.toBeNull();
  });
  it("rejects unsafe URL targets and malformed exchange dates", () => {
    for (const bad of [
      "http://news.fate-go.jp/2024/campaign/",
      "https://news.fate-go.jp.evil.test/2024/campaign/",
      "https://user@news.fate-go.jp/2024/campaign/",
      url + "?redirect=1",
      "https://news.fate-go.jp/2024/../campaign/",
    ])
      expect(() => jpCampaignArticleUrl(bad)).toThrow();
    expect(
      jpExchangePeriod("交換期間 2024年2月30日 18:00～3月1日 12:59"),
    ).toBeNull();
    expect(
      jpExchangePeriod("開催期間 2024年10月6日 18:00～11月15日 12:59"),
    ).toBeNull();
  });
  it("targets the overall campaign without merging its exchange record", () => {
    const period: AnnouncementPeriod = {
      sourceRecordId: "test",
      kind: "CAMPAIGN",
      context: "Campaign Period",
      rawPeriod: "",
      startsAt: "2026-10-01T00:00:00Z",
      endsAt: "2026-11-01T00:00:00Z",
      startTimezone: "UTC",
      endTimezone: "UTC",
      issues: [],
      publicationAllowed: false,
    };
    const base = {
      type: "CAMPAIGN" as const,
      names: ["35 Million Downloads Campaign"],
      startsAt: new Date(period.startsAt!),
      projectedStartsAt: new Date(period.startsAt!),
    };
    expect(
      matchAnnouncementEvent(period, "35M Downloads Campaign", [
        { ...base, id: "overall", campaignComponentId: "exchange" },
        { ...base, id: "exchange" },
      ]).targetEventId,
    ).toBe("overall");
    expect(
      matchAnnouncementEvent(period, "35M Downloads Campaign", [
        {
          ...base,
          id: "overall",
          campaignComponentId: "exchange",
          startsAt: new Date("2026-11-10"),
          projectedStartsAt: new Date("2026-11-10"),
        },
        { ...base, id: "exchange" },
      ]),
    ).toMatchObject({ targetEventId: "overall", windowDays: 60 });
    expect(
      matchAnnouncementEvent(period, "35M Downloads Campaign", [
        { ...base, id: "overall", campaignComponentId: "exchange" },
        { ...base, id: "another-overall", campaignComponentId: "exchange" },
        { ...base, id: "exchange" },
      ]).targetEventId,
    ).toBeNull();
  });
});
