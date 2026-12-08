import { describe, it, expect } from "vitest";
import {
  buildCampaignMissionEvidence,
  verifyCampaignMissionEvidence,
} from "~/server/services/global-campaign-mission-evidence";
import { parsePublisherAnnouncement } from "~/server/services/global-announcement-parser";
import { parseOfficialMissionRows } from "~/server/services/global-mission-periods";
import { announcementCandidateRows } from "~/server/services/global-announcement-collection";

const name = "Lostbelt No.4 Clear Support Campaign";
const url = "https://webview.fate-go.us/2026/0830_lb4_clear_cp/";
const page = {
  pageId: 654306,
  revisionId: 1,
  title: name,
  wikitext: `{{EventHeaderJP|pagename=${name}|type=campaign|start=September 1, 2024 18:00|end=September 30, 2024 23:59}}
== Limited-Time Master Missions ==
{| class="wikitable"
!Mission
!Reward
|-
|【${name}】Clear Section 19 of [[Yuga Kshetra]]
|{{Saint Quartz|3}}
|-
|【${name}】Clear [[Yuga Kshetra]]
|{{Crystallized Lore}}
|}`,
};
const event = {
  id: "campaign",
  name,
  type: "CAMPAIGN",
  sourceRegion: "JP",
  sourceKey: `fandom:JP:page:${page.pageId}:projection:NA`,
  startsAt: new Date("2026-09-01T09:00:00Z"),
  sourceStartsAt: new Date("2024-09-01T09:00:00Z"),
  sourceEndsAt: new Date("2024-09-30T14:59:00Z"),
};
const html = `<title>${name}</title><div class="article"><p>Campaign Period: 2026-09-01 02:00 - 09-30 20:59 PDT</p><p>Mission Period:<br>2026-09-01 02:00 - 09-30 20:59 PDT<br>Rewards Claimable Period:<br>2026-09-01 02:00 - 10-07 20:59 PDT</p><table><tr><th>Mission</th><th>Reward Details</th></tr><tr><td>[${name}] Clear "Section 19" of "Lostbelt No.4"</td><td>Saint Quartz x3</td></tr><tr><td>[${name}] Complete "Lostbelt No.4"</td><td>Crystallized Lore x1</td></tr></table></div>`;
const article = {
  ...parsePublisherAnnouncement(html, url, new Date(0)),
  missions: parseOfficialMissionRows(html, url),
};
const period = article.periods.find((row) => row.kind === "CAMPAIGN")!;
const build = () => buildCampaignMissionEvidence(page, event, article, period);

describe("campaign mission evidence independent of recent chapter imports", () => {
  it("accepts only a caller-verified regional alias and rechecks it at publication", () => {
    const alias = "Lostbelt No.4 Completion Support Campaign";
    const changedHtml = html.replaceAll(name, alias);
    const changed = {
      ...parsePublisherAnnouncement(changedHtml, url, new Date(0)),
      missions: parseOfficialMissionRows(changedHtml, url),
    };
    const changedPeriod = changed.periods.find(
      (row) => row.kind === "CAMPAIGN",
    )!;
    expect(
      buildCampaignMissionEvidence(page, event, changed, changedPeriod),
    ).toBeNull();
    const proof = buildCampaignMissionEvidence(
      page,
      event,
      changed,
      changedPeriod,
      [alias],
    );
    expect(proof).not.toBeNull();
    expect(
      verifyCampaignMissionEvidence(proof, event, proof!.globalArticle),
    ).toBeNull();
    expect(
      verifyCampaignMissionEvidence(proof, event, proof!.globalArticle, [
        alias,
      ]),
    ).toEqual(proof);
  });
  it("attaches evidence only after a unique schedule match and keeps it separate from aliases", () => {
    const report = { articles: [article] } as Parameters<
      typeof announcementCandidateRows
    >[0];
    const sources = new Map([
      [event.id, { page, target: event, verifiedNames: [] }],
    ]);
    const target = {
      id: event.id,
      type: "CAMPAIGN" as const,
      names: [event.name],
      startsAt: event.startsAt,
      projectedStartsAt: event.startsAt,
    };
    const rows = announcementCandidateRows(
      report,
      [target],
      new Map(),
      sources,
    );
    expect(
      rows.some(
        (row) => !!(row.snapshot as Record<string, unknown>).missionEvidence,
      ),
    ).toBe(true);
    expect(
      rows.every(
        (row) => !(row.snapshot as Record<string, unknown>).regionalIdentity,
      ),
    ).toBe(true);
    const ambiguous = announcementCandidateRows(
      report,
      [target, { ...target, id: "duplicate" }],
      new Map(),
      sources,
    );
    expect(
      ambiguous.every(
        (row) => !(row.snapshot as Record<string, unknown>).missionEvidence,
      ),
    ).toBe(true);
  });
  it("uses the existing chapter catalogue to match exact objectives and amounts", () => {
    const proof = build();
    expect(proof).not.toBeNull();
    expect(proof!.missions).toHaveLength(2);
    expect(proof!.missions.map((row) => row.official.endsAt)).toEqual(
      Array(2).fill("2026-10-01T03:59:00.000Z"),
    );
    expect(proof!.missions[0]!.rewards[0]!.eligibility).toContain(
      "Yuga Kshetra",
    );
  });
  it("rejects stale header dates, wrong chapter aliases and changed reward amounts", () => {
    for (const wikitext of [
      page.wikitext.replaceAll("Yuga Kshetra", "Atlantis"),
      page.wikitext.replace("Saint Quartz|3", "Saint Quartz|4"),
      page.wikitext.replace("September 30, 2024", "September 29, 2024"),
      page.wikitext.replace("Section 19", "Section 18"),
    ])
      expect(
        buildCampaignMissionEvidence(
          { ...page, wikitext },
          event,
          article,
          period,
        ),
      ).toBeNull();
    expect(
      buildCampaignMissionEvidence(
        page,
        { ...event, name: "Different Campaign" },
        article,
        period,
      ),
    ).toBeNull();
  });
  it("rejects duplicate objectives and incomplete sets rather than publishing a subset", () => {
    expect(
      buildCampaignMissionEvidence(
        page,
        event,
        { ...article, missions: [article.missions[0]!, article.missions[0]!] },
        period,
      ),
    ).toBeNull();
    expect(
      buildCampaignMissionEvidence(
        page,
        event,
        { ...article, missions: article.missions.slice(0, 1) },
        period,
      ),
    ).toBeNull();
  });
  it("binds evidence to the source page, article hash, period and catalogue identity", () => {
    const proof = build()!;
    expect(
      verifyCampaignMissionEvidence(proof, event, proof.globalArticle),
    ).toEqual(proof);
    for (const changed of [
      { ...proof, pageId: 2 },
      { ...proof, chapterWarId: 2 },
      {
        ...proof,
        globalArticle: {
          ...proof.globalArticle,
          contentHash: `sha256:${"a".repeat(64)}`,
        },
      },
      {
        ...proof,
        globalArticle: {
          ...proof.globalArticle,
          endsAt: "2026-10-02T03:59:00.000Z",
        },
      },
      { ...proof, missions: [...proof.missions, proof.missions[0]!] },
      {
        ...proof,
        missions: [
          {
            ...proof.missions[0]!,
            official: {
              ...proof.missions[0]!.official,
              endsAt: "2026-10-08T03:59:00.000Z",
            },
          },
          proof.missions[1]!,
        ],
      },
    ])
      expect(
        verifyCampaignMissionEvidence(changed, event, proof.globalArticle),
      ).toBeNull();
  });
});
