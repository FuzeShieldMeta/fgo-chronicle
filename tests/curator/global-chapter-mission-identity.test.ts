import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "../../generated/prisma";
import {
  buildChapterMissionProof,
  verifiedChapterMissionAlias,
} from "~/server/services/global-chapter-mission-identity";
import { parseJpCampaignArticle } from "~/server/services/global-jp-campaign-identity";
import { parsePublisherAnnouncement } from "~/server/services/global-announcement-parser";
import { parseOfficialMissionRows } from "~/server/services/global-mission-periods";
import { announcementCandidateRows } from "~/server/services/global-announcement-collection";
import {
  buildGlobalEventReport,
  loadGlobalEventExport,
} from "../../scripts/lib/global-event-candidates.mjs";
import { parseFandomEventHeader } from "../../scripts/lib/fandom-campaign-adapter.mjs";

const jpUrl = "https://news.fate-go.jp/2024/example/";
const url = "https://webview.fate-go.us/2026/example/";
const name = "Ordeal Call III: Bellum Novae Humanitatis, Archetype Inception";
const jpName = "奏章Ⅲ 新霊長後継戦 アーキタイプ・インセプション";
const page = {
  pageId: 123,
  revisionId: 456,
  title: "Ordeal Call 3 Participation Support Campaign",
  wikitext: `{{EventHeaderJP|pagename=Ordeal Call 3 Participation Support Campaign|type=campaign|link=${jpUrl}|start=September 4, 2024 18:00|end=October 31, 2024 12:59}}
== Part I ==
=== Limited-Time Master Missions ===
{| class="wikitable"
!Mission
!Reward
|-
|【Ordeal Call 3 (Part I) Participation Support】Clear Archetype Inception Part I Main Quest
|{{Saint Quartz|5}}
|-
|【Ordeal Call 3 (Part I) Participation Support】Clear 1 Arrow of any Main Quests in Arc 1/Arc 2/Ordeal Call Prologue/Archetype Inception
|{{Saint Quartz|1}}
|}`,
};
const event = {
  id: "support",
  sourceKey: "fandom:JP:page:123:projection:NA",
  sourceRegion: "JP",
  type: "CAMPAIGN",
  sourceStartsAt: new Date("2024-09-04T09:00:00Z"),
  sourceEndsAt: new Date("2024-10-31T03:59:00Z"),
};
const atlas = {
  sourceKind: "GLOBAL_GAME_DATA",
  sourceRecordId: "80001",
  sourceUrl: "https://api.atlasacademy.io/nice/NA/event/80001",
  targetEventId: null,
  reasons: ["MISSING_WAR_ASSOCIATION"],
  assessmentHash: "a".repeat(64),
  snapshot: {
    sourceRecordId: 80001,
    identity: "UNRESOLVED",
    reasons: ["MISSING_WAR_ASSOCIATION"],
    targetEventId: null,
    titleAlias: { scope: "TITLE_ONLY", targetEventId: "chapter" },
    projectedSourceKey: "atlas:JP:event:80001:projection:NA",
    globalName: name,
    eventType: "MAIN_EVENT",
    sourceType: "eventQuest",
    warIds: [],
    embeddedIds: [],
    jpEvidence: {
      url: "https://api.atlasacademy.io/nice/JP/event/80001",
      record: {
        id: 80001,
        type: "eventQuest",
        warIds: [],
        embeddedIds: [],
        name: jpName,
      },
    },
    evidence: {
      sourceKind: "GLOBAL_GAME_DATA",
      sourceRegion: "NA",
      sourceRecordId: "80001",
      url: "https://api.atlasacademy.io/nice/NA/event/80001",
    },
  },
};
const jp = parseJpCampaignArticle(
  `<title>Campaign</title><p>「${jpName}」</p><p>キャンペーン開催期間<br>2024年9月4日(水)18:00～10月31日(木)12:59</p>`,
  jpUrl,
);
const html = `<title>Ordeal Call III Clear Support Campaign</title><div class="article"><p>A campaign to help clear "${name}" will be underway! Campaign Period: 2026-07-29 01:00 - 09-30 20:59 PDT</p><table><tr><th>Mission</th><th>Mission Rewards</th><th>Period</th></tr><tr><td>[Ordeal Call III (Part 1) Clear Support] Clear "${name} (Part 1)"</td><td>Saint Quartz x5</td><td>Mission Period:<br>2026-07-29 01:00 - 09-30 20:59 PDT</td></tr><tr><td>[Ordeal Call III (Part 1) Clear Support] Complete 1 Main Quest Progress Node in Part 1, Part 2, "Ordeal Call Prologue" or "Ordeal Call III" (up to Part 1)</td><td>Saint Quartz x1</td><td>Mission Period:<br>2026-07-29 01:00 - 08-04 20:59 PDT</td></tr></table></div>`;
const announcement = (body = html) => ({
  ...parsePublisherAnnouncement(body, url, new Date()),
  missions: parseOfficialMissionRows(body, url),
});

describe("chapter support identity", () => {
  it("binds mission evidence to the exact Global article and period", () => {
    const article = announcement();
    const proof = buildChapterMissionProof(
      page,
      jp,
      event,
      [atlas],
      [article],
    )!;
    const events = [
      {
        id: event.id,
        type: "CAMPAIGN" as const,
        names: [article.name],
        startsAt: new Date(article.periods[0]!.startsAt!),
        projectedStartsAt: new Date(article.periods[0]!.startsAt!),
      },
    ];
    const report = {
      articles: [article],
      coverageLimited: false,
      publicationAllowed: false as const,
    };
    const rows = announcementCandidateRows(
      report,
      events,
      new Map([[event.id, proof]]),
    );
    expect(
      (rows[0]!.snapshot as Record<string, unknown>).regionalIdentity,
    ).toEqual(proof);
    for (const changed of [
      {
        ...proof,
        globalArticle: {
          ...proof.globalArticle,
          url: "https://webview.fate-go.us/2026/other/",
        },
      },
      {
        ...proof,
        globalArticle: {
          ...proof.globalArticle,
          contentHash: "sha256:" + "c".repeat(64),
        },
      },
    ]) {
      const rejected = announcementCandidateRows(
        report,
        events,
        new Map([[event.id, changed]]),
      );
      expect(
        (rejected[0]!.snapshot as Record<string, unknown>).regionalIdentity,
      ).toBeUndefined();
    }
  });
  it("requires matching JP campaign dates, full chapter identities and every mission", () => {
    const proof = buildChapterMissionProof(
      page,
      jp,
      event,
      [atlas],
      [announcement()],
    );
    expect(proof).not.toBeNull();
    expect(verifiedChapterMissionAlias(proof, event, atlas)).toBe(
      "Ordeal Call III Clear Support Campaign",
    );
    expect(proof!.missions).toHaveLength(2);
    expect(
      buildChapterMissionProof(
        page,
        jp,
        event,
        [atlas],
        [announcement(html.replace("Saint Quartz x1", "Saint Quartz x2"))],
      ),
    ).toBeNull();
    expect(
      buildChapterMissionProof(
        page,
        jp,
        event,
        [atlas],
        [announcement(), announcement()],
      ),
    ).toBeNull();
    expect(
      buildChapterMissionProof(
        page,
        { ...jp, quotedNames: ["Different chapter"] },
        event,
        [atlas],
        [announcement()],
      ),
    ).toBeNull();
    expect(
      verifiedChapterMissionAlias(proof, event, {
        ...atlas,
        assessmentHash: "b".repeat(64),
      }),
    ).toBeNull();
    expect(
      verifiedChapterMissionAlias(
        proof,
        { ...event, sourceEndsAt: new Date("2024-11-01") },
        atlas,
      ),
    ).toBeNull();
  });
});

it.skipIf(process.env.FGO_LIVE_SOURCE_CHECK !== "1")(
  "verifies the live OC III source chain without database access",
  async () => {
    const urls = [
      "https://api.atlasacademy.io/nice/JP/event/80491",
      "https://api.atlasacademy.io/nice/NA/event/80491",
      "https://news.fate-go.jp/2024/ordeal_call_3_participation_cp/",
      "https://webview.fate-go.us/2026/0728_oc3_participation_cp/",
      "https://fategrandorder.fandom.com/api.php?action=query&prop=revisions&pageids=654354&rvprop=ids%7Ccontent&rvslots=main&format=json&formatversion=2",
    ];
    const responses = await Promise.all(
      urls.map(async (u) => {
        const r = await fetch(u, { signal: AbortSignal.timeout(30000) });
        expect(r.ok).toBe(true);
        return r.text();
      }),
    );
    const exports = await Promise.all(
      responses
        .slice(0, 2)
        .map((body, i) =>
          loadGlobalEventExport(
            i === 0 ? "JP" : "NA",
            { minimumRecords: 1 },
            { body: `[${body}]` },
          ),
        ),
    );
    const target = {
      id: "chapter",
      sourceKey: "atlas:JP:event:80491:projection:NA",
      type: "MAIN_EVENT",
      sourceRegion: "JP",
    };
    const report = buildGlobalEventReport(exports[0]!, exports[1]!, [target], {
      from: new Date("2026-01-01"),
      through: new Date("2027-01-01"),
      databaseInspected: true,
    });
    const candidate = report.candidates[0]!;
    const liveAtlas = {
      sourceKind: "GLOBAL_GAME_DATA",
      sourceRecordId: "80491",
      sourceUrl: urls[1]!,
      targetEventId: z.string().nullable().parse(candidate.targetEventId),
      reasons: z.array(z.string()).parse(candidate.reasons),
      snapshot: candidate as Prisma.JsonValue,
      assessmentHash: createHash("sha256")
        .update(JSON.stringify(candidate))
        .digest("hex"),
    };
    const wiki = z
      .object({
        query: z.object({
          pages: z.array(
            z.object({
              pageid: z.number(),
              title: z.string(),
              revisions: z.array(
                z.object({
                  revid: z.number(),
                  slots: z.object({ main: z.object({ content: z.string() }) }),
                }),
              ),
            }),
          ),
        }),
      })
      .parse(JSON.parse(responses[4]!)).query.pages[0]!;
    const livePage = {
      pageId: wiki.pageid,
      revisionId: wiki.revisions[0]!.revid,
      title: wiki.title,
      wikitext: wiki.revisions[0]!.slots.main.content,
    };
    const header = parseFandomEventHeader(livePage.wikitext)!;
    if (!header.startsAt || !header.endsAt)
      throw new Error("Missing campaign bounds");
    const liveEvent = {
      ...event,
      sourceKey: "fandom:JP:page:654354:projection:NA",
      sourceStartsAt: new Date(header.startsAt),
      sourceEndsAt: new Date(header.endsAt),
    };
    const official = {
      ...parsePublisherAnnouncement(responses[3]!, urls[3]!, new Date()),
      missions: parseOfficialMissionRows(responses[3]!, urls[3]!),
    };
    const proof = buildChapterMissionProof(
      livePage,
      parseJpCampaignArticle(responses[2]!, urls[2]!),
      liveEvent,
      [liveAtlas],
      [official],
    );
    expect(proof).not.toBeNull();
    expect(proof!.missions).toHaveLength(18);
    expect(proof!.missions.flatMap((m) => m.rewards)).toHaveLength(19);
    expect(
      [...new Set(proof!.missions.map((m) => m.official.endsAt))].sort(),
    ).toEqual([
      "2026-08-05T03:59:00.000Z",
      "2026-08-12T03:59:00.000Z",
      "2026-08-27T03:59:00.000Z",
      "2026-10-01T03:59:00.000Z",
    ]);
  },
  60000,
);
