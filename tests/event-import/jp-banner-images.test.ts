import { describe, it, expect, vi } from "vitest";
import sharp from "sharp";
import { createHash } from "node:crypto";
import {
  inspectJpBannerImage,
  jpBannerImageEvidence,
  JP_BANNER_IMAGE_LIMITS,
} from "~/server/services/jp-banner-images";
import { inventoryJpBannerAnnouncements } from "~/server/services/jp-banner-inventory";
const url = "https://news.fate-go.jp/wp-content/uploads/2025/schedule.png";
const articleUrl = "https://news.fate-go.jp/2025/example_pu/";
const article = (images = 1) =>
  `<div class="article"><h2 class="title">召喚</h2><p>召喚スケジュール</p>${Array.from({ length: images }, (_, i) => `<p><img src="${i ? url.replace(".png", `${i}.png`) : url}"></p>`).join("")}</div>`;
const png = await sharp({
  create: { width: 2, height: 3, channels: 3, background: "#123456" },
})
  .png()
  .toBuffer();
const response = (bytes = png, headers: Record<string, string> = {}) =>
  new Response(new Uint8Array(bytes), {
    headers: { "content-type": "image/png", ...headers },
  });
const html = (body: string) =>
  new Response(body, { headers: { "content-type": "text/html" } });
const sourceUrl = (input: Parameters<typeof fetch>[0]) =>
  input instanceof Request ? input.url : input.toString();
describe("bounded JP schedule image evidence", () => {
  it("hashes original bytes and validates dimensions without altering the image", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(response());
    expect(await inspectJpBannerImage(url, fetchFn)).toMatchObject({
      url,
      contentHash: createHash("sha256").update(png).digest("hex"),
      bytes: png.length,
      width: 2,
      height: 3,
      format: "png",
    });
    expect(fetchFn).toHaveBeenCalledWith(
      url,
      expect.objectContaining({
        redirect: "manual",
        credentials: "omit",
        cache: "no-store",
      }),
    );
  });
  it.each([
    "https://example.test/wp-content/uploads/schedule.png",
    "http://news.fate-go.jp/wp-content/uploads/schedule.png",
    "https://news.fate-go.jp/2025/private.png",
    `${url}?token=private`,
    "https://user:password@news.fate-go.jp/wp-content/uploads/schedule.png",
  ])("rejects unsafe references before fetching %#", async (source) => {
    const fetchFn = vi.fn<typeof fetch>();
    await expect(inspectJpBannerImage(source, fetchFn)).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
  });
  const invalidHeaders: Record<string, string>[] = [
    { "content-type": "image/svg+xml" },
    { "content-type": "image/jpeg" },
    { "content-length": String(JP_BANNER_IMAGE_LIMITS.maxBytes + 1) },
    { "content-length": "invalid" },
  ];
  it.each(invalidHeaders)(
    "rejects invalid response metadata or mismatched formats %#",
    async (headers) => {
      await expect(
        inspectJpBannerImage(url, async () => response(png, headers)),
      ).rejects.toThrow();
    },
  );
  it("rejects redirects and partial responses without following them", async () => {
    for (const status of [302, 206]) {
      const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(new Uint8Array(png), {
          status,
          headers: {
            "content-type": "image/png",
            location: "https://example.test/private",
          },
        }),
      );
      await expect(inspectJpBannerImage(url, fetchFn)).rejects.toThrow();
      expect(fetchFn).toHaveBeenCalledTimes(1);
    }
  });
  it("enforces streamed byte limits and cancels over-limit bodies", async () => {
    const cancel = vi.fn();
    let chunks = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunks++;
        controller.enqueue(new Uint8Array(1024 * 1024));
      },
      cancel,
    });
    await expect(
      inspectJpBannerImage(
        url,
        async () =>
          new Response(body, { headers: { "content-type": "image/png" } }),
      ),
    ).rejects.toThrow("size limit");
    expect(cancel).toHaveBeenCalled();
    expect(chunks).toBeLessThan(12);
  });
  it("rejects corrupt data and oversized decoded dimensions", async () => {
    await expect(
      inspectJpBannerImage(url, async () =>
        response(Buffer.from("not an image")),
      ),
    ).rejects.toThrow();
    const wide = await sharp({
      create: {
        width: JP_BANNER_IMAGE_LIMITS.maxDimension + 1,
        height: 1,
        channels: 3,
        background: "black",
      },
    })
      .png()
      .toBuffer();
    await expect(
      inspectJpBannerImage(url, async () => response(wide)),
    ).rejects.toThrow();
    await expect(
      inspectJpBannerImage(url, async () =>
        response(png.subarray(0, png.length - 20)),
      ),
    ).rejects.toThrow();
  });
  it("enforces the decoded pixel limit independently of dimension and compressed-byte limits", async () => {
    const image = await sharp({
      create: { width: 4001, height: 4000, channels: 3, background: "black" },
    })
      .png()
      .toBuffer();
    expect(image.length).toBeLessThan(JP_BANNER_IMAGE_LIMITS.maxBytes);
    await expect(
      inspectJpBannerImage(url, async () => response(image)),
    ).rejects.toThrow();
  });
  it("honours cancellation before requesting a source", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchFn = vi.fn<typeof fetch>();
    await expect(
      inspectJpBannerImage(url, fetchFn, controller.signal),
    ).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
  });
  it("binds article and image content, detects replacements at the same URL and ignores duplicate/order-only references", async () => {
    const first = await inspectJpBannerImage(url, async () => response());
    const second = { ...first, contentHash: "f".repeat(64) };
    const a = jpBannerImageEvidence(
      "article-a",
      [{ url }, { url }],
      new Map([[url, first]]),
    );
    expect(a.evidenceFingerprint).toBe(
      jpBannerImageEvidence("article-a", [{ url }], new Map([[url, first]]))
        .evidenceFingerprint,
    );
    expect(a.evidenceFingerprint).not.toBe(
      jpBannerImageEvidence("article-a", [{ url }], new Map([[url, second]]))
        .evidenceFingerprint,
    );
    expect(a.evidenceFingerprint).not.toBe(
      jpBannerImageEvidence("article-b", [{ url }], new Map([[url, first]]))
        .evidenceFingerprint,
    );
    const otherUrl = url.replace(".png", "-other.png"),
      both = new Map([
        [url, first],
        [otherUrl, { ...first, url: otherUrl }],
      ]);
    expect(
      jpBannerImageEvidence("article-a", [{ url }, { url: otherUrl }], both)
        .evidenceFingerprint,
    ).toBe(
      jpBannerImageEvidence("article-a", [{ url: otherUrl }, { url }], both)
        .evidenceFingerprint,
    );
    expect(a).toMatchObject({
      candidateReadsComplete: true,
      interpretation: "UNINTERPRETED",
      publicationAllowed: false,
    });
  });
  it("never fingerprints failed, uninspected or empty candidate sets", () => {
    for (const results of [new Map(), new Map([[url, null]])])
      expect(jpBannerImageEvidence("hash", [{ url }], results)).toMatchObject({
        candidateReadsComplete: false,
        evidenceFingerprint: null,
      });
    expect(
      jpBannerImageEvidence("hash", [], new Map()).evidenceFingerprint,
    ).toBeNull();
  });
  it("requires opt-in and deduplicates shared images across inspected notices", async () => {
    for (const inspectImages of [undefined, 1]) {
      const fetchFn = vi
        .fn<typeof fetch>()
        .mockImplementation(async (input) => {
          const source =
            input instanceof Request ? input.url : input.toString();
          return source.includes("/wp-content/") ? response() : html(article());
        });
      const report = await inventoryJpBannerAnnouncements(
        {
          articleUrls: [articleUrl, articleUrl.replace("example", "other")],
          inspectImages,
        },
        { fetchFn },
      );
      expect(fetchFn).toHaveBeenCalledTimes(inspectImages ? 3 : 2);
      expect(report.scheduleImages.attempted).toBe(inspectImages ? 1 : 0);
      expect(
        report.articles.every((a) =>
          inspectImages
            ? a.inspection!.imageEvidence?.candidateReadsComplete
            : a.inspection!.imageEvidence === null,
        ),
      ).toBe(true);
    }
  });
  it("retains uninspected candidates at the budget limit and never clears image interpretation gaps", async () => {
    const report = await inventoryJpBannerAnnouncements(
      { articleUrls: [articleUrl], inspectImages: 1 },
      {
        fetchFn: async (input) =>
          sourceUrl(input).includes("/wp-content/")
            ? response()
            : html(article(2)),
      },
    );
    expect(report.scheduleImages).toMatchObject({
      status: "LIMITED",
      attempted: 1,
      notInspected: 1,
    });
    expect(report.articles[0]!.inspection!.imageEvidence).toMatchObject({
      candidateReadsComplete: false,
      evidenceFingerprint: null,
    });
    expect(report.articles[0]!.inspection!.schedule.pendingEvidence).toContain(
      "IMAGE_SCHEDULE_UNINTERPRETED",
    );
    expect(report.counts.publishedBanners).toBe(0);
  });
  it("reports image failures separately and sanitizes exceptions", async () => {
    const report = await inventoryJpBannerAnnouncements(
      { articleUrls: [articleUrl], inspectImages: 1 },
      {
        fetchFn: async (input) => {
          if (sourceUrl(input).includes("/wp-content/"))
            throw new Error("private-password");
          return html(article());
        },
      },
    );
    expect(report.status).toBe("partial_failure");
    expect(report.scheduleImages).toMatchObject({
      failed: 1,
      status: "PARTIAL_FAILURE",
    });
    expect(report.articleFailures).toEqual([]);
    expect(JSON.stringify(report)).not.toContain("private-password");
  });
  it("validates image budgets before any network request", async () => {
    const fetchFn = vi.fn<typeof fetch>();
    for (const inspectImages of [-1, 11, NaN, 1.5])
      await expect(
        inventoryJpBannerAnnouncements(
          { articleUrls: [articleUrl], inspectImages },
          { fetchFn },
        ),
      ).rejects.toThrow();
    await expect(
      inventoryJpBannerAnnouncements({ inspectImages: 1 }, { fetchFn }),
    ).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
