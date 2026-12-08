import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  servantAtlasUrl,
  sortFeaturedServants,
} from "~/shared/featured-servants";
import {
  servantThumbnailUrl,
  withServantThumbnail,
} from "~/server/services/servant-thumbnails";
import { FeaturedServantList } from "~/app/timeline/_components/featured-servant-list";

describe("servant thumbnails", () => {
  it("emphasises an alias match while preserving Atlas links", () => {
    const markup = renderToStaticMarkup(
      <FeaturedServantList
        searchQuery="artoria"
        featured={[
          {
            servant: {
              id: 2,
              name: "Altria Pendragon",
              className: "Saber",
              rarity: 5,
              atlasNaAvailable: true,
            },
          },
          {
            servant: { id: 3, name: "Gareth", className: "Lancer", rarity: 4 },
          },
        ]}
      />,
    );
    expect(markup.match(/data-search-match="true"/g)).toHaveLength(1);
    expect(markup).toContain("/db/NA/servant/2/skill-1");
    expect(markup).not.toContain("Solo rate-up");
    expect(markup).not.toContain("Shared rate-up");
  });
  afterEach(() => vi.unstubAllEnvs());
  it("uses English links only for confirmed NA catalogue membership", () => {
    expect(servantAtlasUrl({ id: 272, atlasNaAvailable: true })).toBe(
      "https://apps.atlasacademy.io/db/NA/servant/272/skill-1",
    );
    for (const atlasNaAvailable of [false, null, undefined]) {
      expect(servantAtlasUrl({ id: 482, atlasNaAvailable })).toBe(
        "https://apps.atlasacademy.io/db/JP/servant/482/skill-1",
      );
    }
  });
  it("renders the English link without adding requests or changing row content", () => {
    const markup = renderToStaticMarkup(
      <FeaturedServantList
        featured={[
          {
            servant: {
              id: 272,
              name: "Super Orion",
              className: "Archer",
              rarity: 5,
              atlasNaAvailable: true,
            },
          },
        ]}
      />,
    );
    expect(markup).toContain(
      'href="https://apps.atlasacademy.io/db/NA/servant/272/skill-1"',
    );
    expect(markup).toContain("timeline-servant-description");
    expect(markup).not.toContain("Solo rate-up");
    expect(markup).toContain('rel="noopener noreferrer"');
  });
  it("prefers the configured mirror and does not expose its database path", () => {
    vi.stubEnv("IMAGE_STORAGE_URL", "https://exampleproject.supabase.co");
    const path = `faces/1001000/${"a".repeat(64)}.png`;
    expect(
      withServantThumbnail({
        id: 2,
        name: "Curated",
        faceId: 1001000,
        thumbnailPath: path,
      }),
    ).toEqual({
      id: 2,
      name: "Curated",
      thumbnailUrl: `https://exampleproject.supabase.co/storage/v1/object/public/servant-thumbnails/${path}`,
    });
    expect(
      withServantThumbnail({
        faceId: 1001000,
        thumbnailPath: "../private/file",
      }).thumbnailUrl,
    ).toBe(servantThumbnailUrl(1001000));
  });
  it("exposes the URL but not the database face identifier", () => {
    expect(
      withServantThumbnail({ id: 2, name: "Curated", faceId: 1001000 }),
    ).toEqual({
      id: 2,
      name: "Curated",
      thumbnailUrl: "https://static.atlasacademy.io/JP/Faces/f_1001000.png",
    });
  });
  it("uses the downloaded face identity rather than the collection number", () => {
    expect(servantThumbnailUrl(1001000)).toBe(
      "https://static.atlasacademy.io/JP/Faces/f_1001000.png",
    );
    expect(servantThumbnailUrl(-1)).toBeNull();
    expect(servantThumbnailUrl(null)).toBeNull();
  });
  it("sorts by rarity, keeps a stable tie-break and does not mutate input", () => {
    const servants = [
      { id: 3, name: "R", rarity: 3 },
      { id: 2, name: "SSR", rarity: 5 },
      { id: 1, name: "SSR", rarity: 5 },
      { id: 4, name: "Unknown", rarity: null },
    ];
    expect(sortFeaturedServants(servants).map((s) => s.id)).toEqual([
      1, 2, 3, 4,
    ]);
    expect(servants[0]?.id).toBe(3);
  });
  it("renders labelled sidebar rows with lazy decorative thumbnails", () => {
    const markup = renderToStaticMarkup(
      <FeaturedServantList
        featured={[
          {
            servant: {
              id: 2,
              name: "Altria Pendragon",
              className: "Saber",
              rarity: 5,
              thumbnailUrl: servantThumbnailUrl(1001000),
            },
          },
          {
            servant: {
              id: 999999,
              name: "Missing thumbnail",
              className: "Archer",
              rarity: 4,
            },
          },
        ]}
      />,
    );
    expect(markup).toContain("Altria Pendragon");
    expect(markup).toContain("Missing thumbnail");
    expect(markup).toContain("5★ Servants");
    expect(markup).toContain('loading="lazy"');
    expect(markup).toContain('alt=""');
    expect(markup).not.toContain("Solo rate-up");
    expect(markup).not.toContain("Shared rate-up");
    expect(markup).toContain(
      'href="https://apps.atlasacademy.io/db/JP/servant/2/skill-1"',
    );
    expect(markup).toContain('target="_blank"');
    expect(markup).toContain('rel="noopener noreferrer"');
    expect(markup).toContain("opens in a new tab");
  });
});
