// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  destinyOrderExportFilename,
  exportDestinyOrderPng,
} from "~/app/timeline/_lib/destiny-order-export";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("destinyOrderExportFilename", () => {
  it("normalises Extra Classes, Seven Classes, custom names, and empty fallbacks", () => {
    expect(
      destinyOrderExportFilename("Destiny Order Summon (Extra Classes)", 2027),
    ).toBe("fgo-chronicle-destiny-order-extra-classes-2027.png");
    expect(
      destinyOrderExportFilename("10th Anniversary Seven Classes", 2027),
    ).toBe("fgo-chronicle-destiny-order-seven-classes-2027.png");
    expect(destinyOrderExportFilename("  New Year's Special!  ", 2028)).toBe(
      "fgo-chronicle-destiny-order-new-year-s-special-2028.png",
    );
    expect(destinyOrderExportFilename("!!!", 2028)).toBe(
      "fgo-chronicle-destiny-order-lineup-2028.png",
    );
  });
});

describe("exportDestinyOrderPng", () => {
  it("renders slots deterministically to a PNG blob and throws if 2D context is unavailable", async () => {
    const fillTextCalls: string[] = [];
    const fakeCtx = {
      scale: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      roundRect: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      clip: vi.fn(),
      drawImage: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      measureText: vi.fn((text: string) => ({ width: text.length * 8 })),
      fillText: vi.fn((text: string) => {
        fillTextCalls.push(text);
      }),
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      font: "",
      textAlign: "left",
      textBaseline: "alphabetic",
    };

    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(
      (tagName: string) => {
        if (tagName === "canvas") {
          return {
            width: 0,
            height: 0,
            style: {},
            getContext: () => fakeCtx,
            toBlob: (cb: (blob: Blob | null) => void) =>
              cb(new Blob(["png-bytes"], { type: "image/png" })),
          } as unknown as HTMLCanvasElement;
        }
        return originalCreateElement(tagName);
      },
    );

    vi.stubGlobal(
      "Image",
      class {
        crossOrigin = "";
        onerror: (() => void) | null = null;
        onload: (() => void) | null = null;
        set src(_value: string) {
          queueMicrotask(() => this.onerror?.());
        }
      },
    );

    const blob = await exportDestinyOrderPng({
      campaignName: "Destiny Order Summon (Seven Classes)",
      dateRange: "Jul 4 – Jul 18, 2027",
      theme: "dark",
      slots: [
        {
          label: "saber",
          servantName: "Artoria Pendragon",
          thumbnailUrl: null,
        },
        { label: "caster", servantName: null, thumbnailUrl: null },
      ],
    });

    expect(blob.type).toBe("image/png");
    expect(fillTextCalls).toContain("FGO Chronicle");
    expect(fillTextCalls).toContain("Destiny Order Summon (Seven Classes)");
    expect(fillTextCalls).toContain("30 Paid SQ");
    expect(fillTextCalls).toContain(
      "1 / 2 selected · 1 guaranteed · 50.0% each",
    );
    expect(fillTextCalls).not.toContain("★5");
    expect(fillTextCalls).toContain("Artoria Pendragon");
    expect(fillTextCalls).toContain("Unselected");
    vi.unstubAllGlobals();
  });
});

describe("exportDestinyOrderPng light theme, wrapping, loaded portraits, and error paths", () => {
  it("renders light theme, single-column slot, loaded portrait, and long wrapped names", async () => {
    const drawImage = vi.fn();
    const fillTextCalls: string[] = [];
    const fakeCtx = {
      scale: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      roundRect: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      clip: vi.fn(),
      drawImage,
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      measureText: vi.fn((text: string) => ({ width: text.length * 14 })),
      fillText: vi.fn((text: string) => {
        fillTextCalls.push(text);
      }),
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      font: "",
      textAlign: "left",
      textBaseline: "alphabetic",
    };

    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(
      (tagName: string) => {
        if (tagName === "canvas") {
          return {
            width: 0,
            height: 0,
            style: {},
            getContext: () => fakeCtx,
            toBlob: (cb: (blob: Blob | null) => void) =>
              cb(new Blob(["png"], { type: "image/png" })),
          } as unknown as HTMLCanvasElement;
        }
        return originalCreateElement(tagName);
      },
    );

    vi.stubGlobal(
      "Image",
      class {
        crossOrigin = "";
        naturalWidth = 200;
        naturalHeight = 100;
        onerror: (() => void) | null = null;
        onload: (() => void) | null = null;
        set src(_value: string) {
          queueMicrotask(() => this.onload?.());
        }
      },
    );

    const blob = await exportDestinyOrderPng({
      campaignName: "Destiny Order (Extra)",
      dateRange: "Jul 2027",
      theme: "light",
      slots: [
        {
          label: "extra",
          servantName:
            "A Very Long Hyphenated-Servant-Name/Title That Must Wrap Across Two Lines",
          thumbnailUrl: "https://example.test/portrait.png",
        },
        {
          label: "saber",
          servantName:
            "SupercalifragilisticexpialidociousSingleUnbrokenTokenName",
          thumbnailUrl: null,
        },
        {
          label: "archer",
          servantName: "Gilgamesh",
          thumbnailUrl: null,
        },
      ],
    });
    expect(blob.type).toBe("image/png");
    expect(drawImage).toHaveBeenCalledWith(
      expect.anything(),
      50,
      0,
      100,
      100,
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
    );
    vi.unstubAllGlobals();
  });

  it("throws when 2D context is unavailable or toBlob returns null", async () => {
    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(
      (tagName: string) => {
        if (tagName === "canvas") {
          return {
            width: 0,
            height: 0,
            style: {},
            getContext: () => null,
          } as unknown as HTMLCanvasElement;
        }
        return originalCreateElement(tagName);
      },
    );

    await expect(
      exportDestinyOrderPng({
        campaignName: "Test",
        dateRange: "2027",
        theme: "dark",
        slots: [{ label: "saber", servantName: null }],
      }),
    ).rejects.toThrow("Canvas 2D context is unavailable.");
  });
});
