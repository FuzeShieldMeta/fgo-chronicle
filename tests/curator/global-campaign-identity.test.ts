import { describe, expect, it, vi } from "vitest";
import {
  loadRegionalCampaignProofs,
  pairedRegionalCampaignProof,
  verifiedRegionalCampaignAlias,
} from "~/server/services/global-campaign-identity";
import { GLOBAL_CAMPAIGN_IDENTITY_LIMITS } from "~/shared/global-reconciliation-config";

const jp =
  "{{EventHeaderJP|pagename=30M Downloads Campaign|type=campaign|start=October 4, 2024 18:00|end=November 30, 2024 23:59}}";
const na =
  "{{EventHeaderNA|pagename=25M Downloads Campaign (US)|start=September 3, 2026 21:00|end=October 31, 2026 20:59|timezone=PDT}}";
const page = {
  pageId: 123,
  revisionId: 456,
  title: "30M Downloads Campaign",
  wikitext: jp + na,
};
const event = {
  id: "target",
  type: "CAMPAIGN",
  sourceRegion: "JP",
  sourceKey: "fandom:JP:page:123:projection:NA",
  sourceStartsAt: new Date("2024-10-04T09:00:00Z"),
  sourceEndsAt: new Date("2024-11-30T14:59:00Z"),
};

describe("source-backed regional campaign identity", () => {
  it("accepts explicit regional headers on one canonical source page", () => {
    expect(
      verifiedRegionalCampaignAlias(pairedRegionalCampaignProof(page), event),
    ).toBe("25M Downloads Campaign");
  });
  it("does not infer a counterpart from a translated title or shared reward", () => {
    expect(
      pairedRegionalCampaignProof({
        ...page,
        wikitext: jp + "{{Saint Quartz|30}} [[25M Downloads Campaign (US)]]",
      }),
    ).toBeNull();
  });
  it("rejects ambiguous, commented or unrelated regional headers", () => {
    expect(
      pairedRegionalCampaignProof({ ...page, wikitext: jp + na + na }),
    ).toBeNull();
    expect(
      pairedRegionalCampaignProof({ ...page, wikitext: jp + `<!--${na}-->` }),
    ).toBeNull();
    expect(
      pairedRegionalCampaignProof({
        ...page,
        wikitext: jp + `<nowiki>${na}</nowiki>`,
      }),
    ).toBeNull();
    expect(
      verifiedRegionalCampaignAlias(pairedRegionalCampaignProof(page), {
        ...event,
        sourceKey: "fandom:JP:page:124:projection:NA",
      }),
    ).toBeNull();
    expect(
      verifiedRegionalCampaignAlias(pairedRegionalCampaignProof(page), {
        ...event,
        sourceStartsAt: new Date("2024-10-05"),
      }),
    ).toBeNull();
    expect(
      verifiedRegionalCampaignAlias(pairedRegionalCampaignProof(page), {
        ...event,
        sourceRegion: "NA",
      }),
    ).toBeNull();
    expect(
      verifiedRegionalCampaignAlias(pairedRegionalCampaignProof(page), {
        ...event,
        type: "MAIN_EVENT",
      }),
    ).toBeNull();
  });
  it("rejects altered or malformed proof", () => {
    const proof = pairedRegionalCampaignProof(page)!;
    expect(
      verifiedRegionalCampaignAlias(
        { ...proof, naHeader: proof.naHeader.replace("25M", "24M") },
        event,
      ),
    ).toBeNull();
    expect(
      verifiedRegionalCampaignAlias({ ...proof, revisionId: -1 }, event),
    ).toBeNull();
  });
  it("fetches a bounded fixed API URL without credentials or redirects", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          query: {
            pages: [
              {
                pageid: page.pageId,
                title: page.title,
                revisions: [
                  {
                    revid: page.revisionId,
                    slots: { main: { content: page.wikitext } },
                  },
                ],
              },
            ],
          },
        }),
      ),
    );
    const first = await loadRegionalCampaignProofs([event, event], fetchFn);
    const second = await loadRegionalCampaignProofs(
      [event],
      fetchFn.mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              query: {
                pages: [
                  {
                    pageid: page.pageId,
                    title: page.title,
                    revisions: [
                      {
                        revid: page.revisionId,
                        slots: { main: { content: page.wikitext } },
                      },
                    ],
                  },
                ],
              },
            }),
          ),
      ),
    );
    expect([...second]).toEqual([...first]);
    const [url, options] = fetchFn.mock.calls[0]!;
    const target = url instanceof Request ? url.url : url.toString();
    expect(new URL(target).origin).toBe("https://fategrandorder.fandom.com");
    expect(new URL(target).searchParams.get("pageids")).toBe("123");
    expect(options).toMatchObject({ credentials: "omit", redirect: "manual" });
  });
  it("rejects failed, oversized, unexpected and duplicate source responses", async () => {
    await expect(
      loadRegionalCampaignProofs(
        [event],
        async () => new Response("denied", { status: 403 }),
      ),
    ).rejects.toThrow();
    await expect(
      loadRegionalCampaignProofs(
        [event],
        async () =>
          new Response(
            "x".repeat(GLOBAL_CAMPAIGN_IDENTITY_LIMITS.maxBodyBytes + 1),
          ),
      ),
    ).rejects.toThrow(/size limit/);
    for (const pages of [
      [{ pageid: 999, title: "unrelated" }],
      [
        { pageid: 123, title: "duplicate" },
        { pageid: 123, title: "duplicate" },
      ],
    ]) {
      await expect(
        loadRegionalCampaignProofs(
          [event],
          async () => new Response(JSON.stringify({ query: { pages } })),
        ),
      ).rejects.toThrow(/unexpected page/);
    }
    await expect(
      loadRegionalCampaignProofs(
        Array.from(
          { length: GLOBAL_CAMPAIGN_IDENTITY_LIMITS.maxPages + 1 },
          (_, i) => ({
            ...event,
            sourceKey: `fandom:JP:page:${i + 1}:projection:NA`,
          }),
        ),
      ),
    ).rejects.toThrow(/page limit/);
  });
});
