import { describe, expect, it, vi } from "vitest";
import { parsePublisherAnnouncement } from "~/server/services/global-announcement-parser";
import { resolveGlobalSummonServants } from "~/server/services/global-summon-servants";
import { matchesCampaignSlugPrefix } from "~/server/services/global-banner-initialization";
import { previewGlobalBannerPublication } from "~/server/services/global-banner-publication";

describe("global banner importer edge-case hardening", () => {
  it("extracts unranked ascension name changes under a ranked subject and disambiguates parenthetical class", () => {
    const html = `<!doctype html><html><head><title>[Ongoing] [Summon] Christmas Eve in Pohjola Free Quest Backup Koyanskaya of Dark Pickup Summon</title></head><body>
      <div class="article">
        <p>"Christmas Eve in Pohjola Free Quest Backup Koyanskaya of Dark Pickup Summon" Period:<br/>2026-12-17 20:00 - 12-24 19:59 PST (GMT -8)</p>
        <div class="attention_gold">
          <p>[Pickup]</p>
          <p><span class="pu_txt_red">Limited Time Servant</span><br/><span class="indent">- ★5 (SSR) Koyanskaya of Dark</span></p>
          <p><span class="pu_txt_red">Permanent Servant</span><br/><span class="indent">- ★4 (SR) Tenochtitlan (Pretender) (Tlāloc)</span></p>
        </div>
        <p><span class="notice">Two Servants, including ★5 (SSR) Koyanskaya of Dark</span>, and three Limited Time Craft Essences will be available for Pickup!</p>
        <hr/>
        <p>* The name displayed for ★4 (SR) Tenochtitlan (Pretender) (Tlāloc) will change from "Tlāloc" to "Tenochtitlan" with Stage 3 Ascension.</p>
      </div>
    </body></html>`;

    const parsed = parsePublisherAnnouncement(
      html,
      "https://webview.fate-go.us/2026/1217_christmas2026_qbpu/",
      new Date("2026-12-18T00:00:00Z"),
    );

    expect(parsed.summonSections).toHaveLength(1);
    const tlaloc = parsed.summonSections?.[0]?.rawServants[1];
    expect(tlaloc?.ascensionNames).toEqual(["Tlāloc", "Tenochtitlan"]);

    const resolved = resolveGlobalSummonServants(parsed.summonSections ?? [], [
      {
        id: 334,
        name: "Koyanskaya of Dark",
        className: "Foreigner",
        rarity: 5,
        atlasNaAvailable: true,
      },
      {
        id: 372,
        name: "Tlāloc",
        className: "Pretender",
        rarity: 4,
        atlasNaAvailable: true,
      },
      {
        id: 422,
        name: "Tenochtitlan (Moon Cancer)",
        className: "Moon Cancer",
        rarity: 4,
        atlasNaAvailable: true,
      },
    ]);

    expect(resolved[0]?.catalogueResolution.status).toBe("MATCHED");
    expect(
      resolved[0]?.catalogueResolution.members.map((m) => m.servantId),
    ).toEqual([334, 372]);
  });

  it("resolves EoR trailing pseudo-name parentheticals without falsely stripping variant qualifiers", () => {
    const catalogue = [
      {
        id: 170,
        name: "Wu Zetian",
        className: "Assassin",
        rarity: 4,
        atlasNaAvailable: true,
      },
      {
        id: 359,
        name: "Wu Zetian (Caster)",
        className: "Caster",
        rarity: 4,
        atlasNaAvailable: true,
      },
      {
        id: 169,
        name: "Scheherazade",
        className: "Caster",
        rarity: 5,
        atlasNaAvailable: true,
      },
      {
        id: 2,
        name: "Altria Pendragon",
        className: "Saber",
        rarity: 5,
        atlasNaAvailable: true,
      },
    ];
    const baseSection = {
      version: 1,
      sourceUrl: "https://webview.fate-go.us/2026/1214_christmas2026_pu3/",
      articleContentHash: "a".repeat(64),
      sourceSectionId: null,
      periodSourceRecordId: "/2026/1214_christmas2026_pu3/:period:0",
      startsAt: "2026-12-15T04:00:00.000Z",
      endsAt: "2026-12-22T03:59:00.000Z",
      rawPeriod: "2026-12-14 20:00 - 12-21 19:59 PST (GMT -8)",
      evidenceHash: "b".repeat(64),
      status: "EXTRACTED_REVIEW_REQUIRED" as const,
      issues: [],
      identityConfirmed: false as const,
      publicationAllowed: false as const,
    };

    const [matched] = resolveGlobalSummonServants(
      [
        {
          ...baseSection,
          rawServants: [
            {
              name: "Wu Zetian (Assassin) (Assassin of the Nightless City)",
              className: null,
              rarity: 4,
            },
            {
              name: "Scheherazade (Caster of the Nightless City)",
              className: null,
              rarity: 5,
            },
          ],
        },
      ],
      catalogue,
    );
    expect(matched?.catalogueResolution.status).toBe("MATCHED");
    expect(
      matched?.catalogueResolution.members.map((m) => m.servantId),
    ).toEqual([170, 169]);

    const [unmatched] = resolveGlobalSummonServants(
      [
        {
          ...baseSection,
          rawServants: [
            {
              name: "Altria Pendragon (Unknown Variant)",
              className: null,
              rarity: 5,
            },
          ],
        },
      ],
      catalogue,
    );
    expect(unmatched?.catalogueResolution.status).toBe("HELD");
    expect(unmatched?.catalogueResolution.members[0]?.status).toBe("NOT_FOUND");
  });

  it("matches NA campaign slug prefixes across different MMDD publish dates within the same year", () => {
    expect(
      matchesCampaignSlugPrefix(
        "https://webview.fate-go.us/2026/1217_christmas2026_qbpu/",
        "https://webview.fate-go.us/2026/1203_christmas2026/",
      ),
    ).toBe(true);
    expect(
      matchesCampaignSlugPrefix(
        "https://webview.fate-go.us/2026/1217_christmas2026_qbpu/",
        "https://webview.fate-go.us/2025/1203_christmas2026/",
      ),
    ).toBe(false);
    expect(
      matchesCampaignSlugPrefix(
        "https://webview.fate-go.us/2026/1217_christmas2026_qbpu/",
        "https://webview.fate-go.us/2026/1201_christmas2026_cp/",
      ),
    ).toBe(false);
  });

  it("accepts a directly promoted OFFICIAL event anchor without a GlobalEventCandidate", async () => {
    const html = `<!doctype html><html><head><title>[Ongoing] [Summon] Christmas Eve in Pohjola Free Quest Backup Koyanskaya of Dark Pickup Summon</title></head><body>
      <div class="article">
        <p>"Christmas Eve in Pohjola Free Quest Backup Koyanskaya of Dark Pickup Summon" Period:<br/>2026-12-17 20:00 - 12-24 19:59 PST (GMT -8)</p>
        <div class="attention_gold">
          <p>[Pickup]</p>
          <p><span class="pu_txt_red">Limited Time Servant</span><br/><span class="indent">- ★5 (SSR) Koyanskaya of Dark</span></p>
        </div>
        <p><span class="notice">★5 (SSR) Koyanskaya of Dark</span> will be available for Pickup!</p>
        <p><a href="/2026/1203_christmas2026/">Event Details</a></p>
        <hr/>
      </div>
    </body></html>`;
    const url = "https://webview.fate-go.us/2026/1217_christmas2026_qbpu/";
    const article = parsePublisherAnnouncement(
      html,
      url,
      new Date("2026-12-18T00:00:00Z"),
    );
    const catalogue = new Map([
      [
        334,
        {
          name: "Koyanskaya of Dark",
          className: "Foreigner",
          rarity: 5,
          atlasNaAvailable: true,
        },
      ],
    ]);
    const resolved = resolveGlobalSummonServants(article.summonSections ?? [], [
      { id: 334, ...catalogue.get(334)! },
    ]);
    const section = resolved[0]!;

    const makeTx = (status: "OFFICIAL" | "PROJECTED") => ({
      $executeRaw: vi.fn().mockResolvedValue(0),
      event: {
        findUnique: vi.fn().mockResolvedValue({
          id: "evt-pohjola",
          name: "Pohjola's Christmas Eve",
          type: "MAIN_EVENT",
          status,
          familyId: "fam-pohjola",
          sourceUrl: "https://webview.fate-go.us/2026/1203_christmas2026/",
          curation: null,
          bannerCampaign: {
            sourceKey: "campaign:event:pohjola",
            name: "Christmas Eve in Pohjola",
          },
          globalBaseline: null,
          dateOverlay: null,
          family: { id: "fam-pohjola", curation: null },
        }),
      },
      servant: {
        findMany: vi
          .fn()
          .mockResolvedValue([{ id: 334, ...catalogue.get(334)! }]),
      },
      globalEventCandidate: {
        findUnique: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([]),
      },
      banner: { findMany: vi.fn().mockResolvedValue([]) },
    });

    const input = {
      version: 1 as const,
      sourceUrl: url,
      expectedArticleContentHash: article.contentHash.replace(/^sha256:/u, ""),
      eventId: "evt-pohjola",
      campaignCandidateId: null,
      acknowledgeUnparsedContexts: true,
      bindings: [
        {
          sourceKey: "publisher:NA:pickup:2026_1217_christmas2026_qbpu",
          sectionEvidenceHash: section.evidenceHash,
          rosterEvidenceHash: section.rosterProposal.evidenceHash,
          completeRoster: true,
          standardRates: true,
        },
      ],
    };

    const officialDb = {
      $transaction: vi.fn(
        async (fn: (tx: ReturnType<typeof makeTx>) => unknown) =>
          fn(makeTx("OFFICIAL")),
      ),
    };
    const officialPreview = await previewGlobalBannerPublication(
      officialDb as never,
      article,
      catalogue,
      input,
      { allowReviewedMode: false },
    );
    expect(officialPreview.rows[0]?.issues).not.toContain(
      "VERIFIED_GLOBAL_FAMILY_REQUIRED",
    );

    const projectedDb = {
      $transaction: vi.fn(
        async (fn: (tx: ReturnType<typeof makeTx>) => unknown) =>
          fn(makeTx("PROJECTED")),
      ),
    };
    const projectedPreview = await previewGlobalBannerPublication(
      projectedDb as never,
      article,
      catalogue,
      input,
      { allowReviewedMode: false },
    );
    expect(projectedPreview.rows[0]?.issues).toContain(
      "VERIFIED_GLOBAL_FAMILY_REQUIRED",
    );
  });
});
