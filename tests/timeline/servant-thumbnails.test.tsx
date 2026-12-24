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
import { ServantIdentity } from "~/app/timeline/_components/servant-thumbnail";

describe("servant thumbnails", () => {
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
    ).toBeNull();
  });
  it("omits the database face identifier and returns null when unmirrored", () => {
    expect(
      withServantThumbnail({ id: 2, name: "Curated", faceId: 1001000 }),
    ).toEqual({
      id: 2,
      name: "Curated",
      thumbnailUrl: null,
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
  it("renders labelled servant identity with lazy decorative thumbnails", () => {
    const markup = renderToStaticMarkup(
      <div>
        <ServantIdentity
          name="Altria Pendragon"
          className="Saber"
          rarity={5}
          thumbnailUrl={servantThumbnailUrl(1001000)}
          size={36}
        />
        <ServantIdentity
          name="Missing thumbnail"
          className="Archer"
          rarity={4}
          size={36}
        />
      </div>,
    );
    expect(markup).toContain("Altria Pendragon");
    expect(markup).toContain("Missing thumbnail");
    expect(markup).toContain("timeline-servant-description");
    expect(markup).toContain('loading="lazy"');
    expect(markup).toContain('alt=""');
  });
});
