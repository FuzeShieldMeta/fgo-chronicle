import { describe, expect, it } from "vitest";
import { parsePublisherAnnouncement } from "~/server/services/global-announcement-parser";
import {
  resolveGlobalSummonServants,
  type GlobalSummonCatalogueEntry,
} from "~/server/services/global-summon-servants";
import { SERVANT_CATALOGUE_LIMITS } from "~/shared/global-reconciliation-config";

const url = "https://webview.fate-go.us/2026/1107_100million_pu/";
function section(name = "Scáthach-Skadi", className = "Ruler", rarity = 5) {
  return parsePublisherAnnouncement(
    `<title>Pickup Summon</title><div class="article"><div><p>Pickup Summon Period: 2026-11-07 04:00 - 11-20 19:59 PST (GMT -8)</p><p>Pickup Servants:</p><table><tr><th>Class</th><th>Rarity</th><th>Servant</th></tr><tr><td>${className}</td><td>${"★".repeat(rarity)}</td><td>${name}</td></tr></table></div></div>`,
    url,
    new Date("2026-11-09"),
  ).summonSections!;
}
const caster: GlobalSummonCatalogueEntry = {
  id: 215,
  name: "Scáthach-Skadi",
  className: "Caster",
  rarity: 5,
  atlasNaAvailable: true,
};
const ruler: GlobalSummonCatalogueEntry = {
  ...caster,
  id: 357,
  className: "Ruler",
};
const resolve = (rows: GlobalSummonCatalogueEntry[], sections = section()) =>
  resolveGlobalSummonServants(sections, rows)[0]!;
describe("Global source roster catalogue resolution", () => {
  it("uses source class and rarity to select the exact variant without publishing", () => {
    const result = resolve([caster, ruler]);
    expect(result.catalogueResolution).toMatchObject({
      status: "MATCHED",
      members: [{ servantId: 357, status: "MATCHED" }],
      publicationAllowed: false,
    });
    expect(result.identityConfirmed).toBe(false);
    expect(result.publicationAllowed).toBe(false);
    expect(result.rawServants).toEqual(section()[0]!.rawServants);
    expect(
      resolve([caster, ruler], section("Scáthach-Skadi", "Caster"))
        .catalogueResolution.members[0]?.servantId,
    ).toBe(215);
  });
  it.each([
    ["unknown name", [], "NOT_FOUND"],
    ["different class", [caster], "CLASS_MISMATCH"],
    ["different rarity", [{ ...ruler, rarity: 4 }], "RARITY_MISMATCH"],
    ["ambiguous identity", [ruler, { ...ruler, id: 999 }], "AMBIGUOUS"],
    [
      "legacy spreadsheet metadata",
      [{ ...ruler, atlasNaAvailable: null }],
      "NA_CATALOGUE_UNVERIFIED",
    ],
    [
      "JP-only metadata",
      [{ ...ruler, atlasNaAvailable: false }],
      "NA_CATALOGUE_UNVERIFIED",
    ],
  ] as const)("holds %s", (_label, rows, status) => {
    expect(resolve([...rows]).catalogueResolution).toMatchObject({
      status: "HELD",
      members: [{ status, servantId: null }],
      issues: ["PICKUP_CATALOGUE_UNRESOLVED"],
    });
  });
  it("uses a canonical class-qualified name only when the qualifier agrees with the actual class", () => {
    const qualified = { ...ruler, name: "Scáthach-Skadi (Ruler)" };
    expect(
      resolve([caster, qualified]).catalogueResolution.members[0],
    ).toMatchObject({
      status: "MATCHED",
      servantId: 357,
      candidateIds: [215, 357],
    });
    expect(
      resolve([caster, qualified], section("Scáthach-Skadi (Ruler)"))
        .catalogueResolution.members[0],
    ).toMatchObject({ status: "MATCHED", servantId: 357 });
    expect(
      resolve([{ ...qualified, className: "Caster" }]).catalogueResolution
        .status,
    ).toBe("HELD");
    expect(
      resolve([{ ...qualified, name: "Scáthach-Skadi (Summer)" }])
        .catalogueResolution.status,
    ).toBe("HELD");
    expect(
      resolve([{ ...qualified, name: "Scáthach-Skadi (Alter)" }])
        .catalogueResolution.status,
    ).toBe("HELD");
  });
  it("preserves explicit variant names rather than creating ambiguity from any parenthesized suffix", () => {
    const base = {
      id: 195,
      name: "Abigail Williams",
      className: "Foreigner",
      rarity: 5,
      atlasNaAvailable: true,
    };
    const summer = { ...base, id: 289, name: "Abigail Williams (Summer)" };
    expect(
      resolve([base, summer], section("Abigail Williams", "Foreigner"))
        .catalogueResolution.members[0],
    ).toMatchObject({ status: "MATCHED", servantId: 195, candidateIds: [195] });
    expect(
      resolve([base, summer], section("Abigail Williams (Summer)", "Foreigner"))
        .catalogueResolution.members[0],
    ).toMatchObject({ status: "MATCHED", servantId: 289 });
  });
  it("retains ambiguity when two catalogue IDs share the same name, class and rarity after class qualification", () => {
    const duplicate = { ...ruler, id: 999, name: "Scáthach-Skadi (Ruler)" };
    expect(
      resolve([ruler, duplicate]).catalogueResolution.members[0],
    ).toMatchObject({
      status: "AMBIGUOUS",
      servantId: null,
      candidateIds: [357, 999],
    });
  });
  it("distinguishes same-class servants by rarity", () => {
    const fiveStar = {
      id: 900,
      name: "Elisabeth Bathory",
      className: "Lancer",
      rarity: 5,
      atlasNaAvailable: true,
    };
    const fourStar = { ...fiveStar, id: 901, rarity: 4 };
    expect(
      resolve([fiveStar, fourStar], section("Elisabeth Bathory", "Lancer", 5))
        .catalogueResolution.members[0]?.servantId,
    ).toBe(900);
    expect(
      resolve([fiveStar, fourStar], section("Elisabeth Bathory", "Lancer", 4))
        .catalogueResolution.members[0]?.servantId,
    ).toBe(901);
  });
  it("retains source parsing holds even when every name matches", () => {
    const sections = section();
    sections[0]!.issues.push("PICKUP_SECTION_SCOPE_UNRESOLVED");
    expect(resolve([ruler], sections).catalogueResolution).toMatchObject({
      status: "HELD",
      issues: ["PICKUP_SECTION_SCOPE_UNRESOLVED"],
    });
  });
  it("normalizes whitespace and width but does not use search nicknames or discard unknown variant suffixes", () => {
    expect(
      resolve([ruler], section(" Scáthach-Skadi ", " Ruler "))
        .catalogueResolution.status,
    ).toBe("MATCHED");
    expect(
      resolve([ruler], section("Shishou")).catalogueResolution.status,
    ).toBe("HELD");
    expect(
      resolve([ruler], section("Scáthach-Skadi (Summer)")).catalogueResolution
        .status,
    ).toBe("HELD");
  });
  it("pins catalogue changes, ignores row order and retains separate source clocks", () => {
    const first = resolve([caster, ruler]);
    expect(resolve([ruler, caster]).catalogueResolution.evidenceHash).toBe(
      first.catalogueResolution.evidenceHash,
    );
    expect(
      resolve([caster, { ...ruler, rarity: 4 }]).catalogueResolution
        .evidenceHash,
    ).not.toBe(first.catalogueResolution.evidenceHash);
    expect(first.startsAt).toBe("2026-11-07T12:00:00.000Z");
    expect(first.endsAt).toBe("2026-11-21T03:59:00.000Z");
  });
  it("holds duplicate resolved identities and rejects an oversized catalogue", () => {
    const sections = section();
    sections[0]!.rawServants.push({ ...sections[0]!.rawServants[0]! });
    expect(resolve([ruler], sections).catalogueResolution.issues).toContain(
      "DUPLICATE_PICKUP_IDENTITY",
    );
    expect(() =>
      resolve(
        Array.from(
          { length: SERVANT_CATALOGUE_LIMITS.maxRecords + 1 },
          (_, id) => ({ ...ruler, id }),
        ),
      ),
    ).toThrow("matching limit");
  });
  it("holds unsupported ordinary-rate formats even after every identity resolves", () => {
    const sections = section();
    sections[0]!.rawServants.push({
      name: "Another SSR",
      className: "Caster",
      rarity: 5,
    });
    const preview = resolve(
      [ruler, { ...caster, id: 901, name: "Another SSR" }],
      sections,
    );
    expect(preview.catalogueResolution.status).toBe("MATCHED");
    expect(preview.rosterProposal).toMatchObject({
      status: "HELD",
      issues: ["ROSTER_RATE_FORMAT_UNSUPPORTED"],
      publicationAllowed: false,
    });
  });
  it("keeps source and identity holds on roster proposals and pins their review hashes", () => {
    const preview = resolve([ruler]);
    expect(preview.rosterProposal).toMatchObject({
      status: "REQUIRES_ROSTER_REVIEW",
      rateRule: "STANDARD_RATE_UP",
      featured: [{ servantId: 357, rarity: 5, soloRateUp: true }],
      publicationAllowed: false,
    });
    expect(resolve([]).rosterProposal.status).toBe("HELD");
    const sections = section();
    sections[0]!.issues.push("PICKUP_SECTION_SCOPE_UNRESOLVED");
    expect(resolve([ruler], sections).rosterProposal.issues).toContain(
      "PICKUP_SECTION_SCOPE_UNRESOLVED",
    );
    expect(
      resolve([{ ...ruler, id: 998 }]).rosterProposal.evidenceHash,
    ).not.toBe(preview.rosterProposal.evidenceHash);
  });

  it("pins identity fields consistently across native and offline inputs without including asset metadata or alias order", () => {
    const first = {
      ...ruler,
      aliases: ["One alias", "Another alias"],
      faceId: 100,
    };
    const second = {
      ...ruler,
      aliases: ["Another alias", "One alias", "One alias"],
      faceId: 200,
      thumbnailPath: "changed/face.png",
    };
    expect(resolve([first]).catalogueResolution.evidenceHash).toBe(
      resolve([second]).catalogueResolution.evidenceHash,
    );
    expect(resolve([first]).rosterProposal.evidenceHash).toBe(
      resolve([second]).rosterProposal.evidenceHash,
    );
  });
});
