import { describe, expect, it, vi } from "vitest";

import {
  fetchFandomCategoryMembers,
  fetchFandomRevisions,
  fetchAllFandomRevisions,
  fandomCategoryUrl,
  fandomRevisionUrl,
} from "../../scripts/lib/fandom-source.mjs";

/** @param {string} body @param {{ok?: boolean, status?: number}} [options] */
function response(body, { ok = true, status = 200 } = {}) {
  return { ok, status, text: vi.fn().mockResolvedValue(body) };
}

describe("Fandom revision source", () => {
  it("reports each completed batch without page names or source content", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(response(JSON.stringify({ query: { pages: [] } })));
    const onBatch = vi.fn();
    const titles = Array.from({ length: 51 }, (_, index) => `Page ${index}`);
    await fetchAllFandomRevisions(titles, { fetchFn, onBatch });
    expect(onBatch.mock.calls).toEqual([
      [50, 50],
      [1, 1],
    ]);
  });
  it("requests revision content and follows redirects", () => {
    const url = new URL(fandomRevisionUrl(["Event List/2025 Events"]));
    expect(url.searchParams.get("prop")).toBe("revisions");
    expect(url.searchParams.get("redirects")).toBe("1");
  });

  it("requests main-namespace category members", () => {
    const url = new URL(fandomCategoryUrl("Current Event"));
    expect(url.searchParams.get("cmtitle")).toBe("Category:Current Event");
    expect(url.searchParams.get("cmnamespace")).toBe("0");
  });

  it("returns revision provenance and a content hash", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      response(
        JSON.stringify({
          query: {
            pages: [
              {
                pageid: 665763,
                title: "Ordeal Call 4 Pre-Release Campaign",
                revisions: [
                  {
                    revid: 1577752,
                    timestamp: "2025-05-07T05:04:34Z",
                    slots: { main: { content: "{{EventHeaderJP}}" } },
                  },
                ],
              },
            ],
          },
        }),
      ),
    );
    const pages = await fetchFandomRevisions(["Campaign"], {
      fetchFn,
      timeoutSignal: () => undefined,
    });
    expect(pages[0]).toMatchObject({
      pageId: 665763,
      revisionId: 1577752,
      contentHash: expect.stringMatching(/^sha256:/),
    });
  });

  it("preserves every requested title that redirects to a canonical page", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      response(
        JSON.stringify({
          query: {
            normalized: [{ from: "Grouped_campaign", to: "Grouped campaign" }],
            redirects: [
              { from: "Campaign Part 1", to: "Grouped campaign" },
              { from: "Campaign Part 2", to: "Grouped campaign" },
            ],
            pages: [
              {
                pageid: 100,
                title: "Grouped campaign",
                revisions: [
                  {
                    revid: 101,
                    timestamp: "2026-09-01T00:00:00Z",
                    slots: { main: { content: "{{EventHeaderJP}}" } },
                  },
                ],
              },
            ],
          },
        }),
      ),
    );

    const pages = await fetchFandomRevisions(
      ["Campaign Part 1", "Campaign Part 2"],
      { fetchFn, timeoutSignal: () => undefined },
    );

    expect(pages[0]).toMatchObject({
      title: "Grouped campaign",
      aliases: expect.arrayContaining(["Campaign Part 1", "Campaign Part 2"]),
    });
  });

  it("retries HTTP failures and reports exhausted retrieval", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(response("unavailable", { ok: false, status: 503 }));
    await expect(
      fetchFandomRevisions(["Campaign"], {
        attempts: 2,
        fetchFn,
        delayFn: async () => undefined,
        timeoutSignal: () => undefined,
      }),
    ).rejects.toThrow("Fandom retrieval failed: Fandom returned HTTP 503");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("rejects malformed and incomplete revision responses", async () => {
    await expect(
      fetchFandomRevisions(["Campaign"], {
        attempts: 1,
        fetchFn: vi.fn().mockResolvedValue(response("not json")),
        timeoutSignal: () => undefined,
      }),
    ).rejects.toThrow("Fandom retrieval failed");

    await expect(
      fetchFandomRevisions(["Campaign"], {
        attempts: 1,
        fetchFn: vi
          .fn()
          .mockResolvedValue(
            response(JSON.stringify({ query: { pages: [] } })),
          ),
        timeoutSignal: () => undefined,
      }),
    ).resolves.toEqual([]);
  });

  it("follows category continuation tokens", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        response(
          JSON.stringify({
            query: {
              categorymembers: [{ pageid: 1, ns: 0, title: "First" }],
            },
            continue: { cmcontinue: "next", continue: "-||" },
          }),
        ),
      )
      .mockResolvedValueOnce(
        response(
          JSON.stringify({
            query: {
              categorymembers: [{ pageid: 2, ns: 0, title: "Second" }],
            },
          }),
        ),
      );
    await expect(
      fetchFandomCategoryMembers("Current Event", {
        fetchFn,
        timeoutSignal: () => undefined,
      }),
    ).resolves.toEqual([
      { pageid: 1, ns: 0, title: "First" },
      { pageid: 2, ns: 0, title: "Second" },
    ]);
  });
});
