// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CanvasExportBlockedError,
  assertCanvasReadbackUnblocked,
  formatCanvasExportError,
  loadExportImage,
} from "~/app/timeline/_lib/canvas-export-utils";

describe("canvas-export-utils", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("allows canvas export when pixel readback matches drawn probe colours", () => {
    const fakeData = new Uint8ClampedArray(32 * 32 * 4);
    for (let y = 0; y < 32; y += 1) {
      const rgba = y < 16 ? [29, 59, 102, 255] : [212, 169, 78, 255];
      for (let x = 0; x < 32; x += 1) {
        const offset = (y * 32 + x) * 4;
        fakeData[offset] = rgba[0]!;
        fakeData[offset + 1] = rgba[1]!;
        fakeData[offset + 2] = rgba[2]!;
        fakeData[offset + 3] = rgba[3]!;
      }
    }

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      fillStyle: "",
      fillRect: vi.fn(),
      getImageData: vi.fn(() => ({ data: fakeData })),
    } as unknown as CanvasRenderingContext2D);

    expect(() => assertCanvasReadbackUnblocked()).not.toThrow();
  });

  it("throws CanvasExportBlockedError when browser returns vertical-stripe noise", () => {
    const striped = new Uint8ClampedArray(32 * 32 * 4);
    for (let i = 0; i < striped.length; i += 4) {
      striped[i] = 255;
      striped[i + 1] = 255;
      striped[i + 2] = 255;
      striped[i + 3] = 255;
    }

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      fillStyle: "",
      fillRect: vi.fn(),
      getImageData: vi.fn(() => ({ data: striped })),
    } as unknown as CanvasRenderingContext2D);

    expect(() => assertCanvasReadbackUnblocked()).toThrow(
      CanvasExportBlockedError,
    );
  });

  it("throws CanvasExportBlockedError when getImageData throws SecurityError", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      fillStyle: "",
      fillRect: vi.fn(),
      getImageData: vi.fn(() => {
        throw new DOMException("Tainted", "SecurityError");
      }),
    } as unknown as CanvasRenderingContext2D);

    expect(() => assertCanvasReadbackUnblocked()).toThrow(
      CanvasExportBlockedError,
    );
  });

  it("loads same-origin assets with credentials and external portraits with cache: no-store", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(new Blob(["png"], { type: "image/png" })),
    });
    vi.stubGlobal("fetch", fetchMock);
    const createObjectURL = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:mock-image");
    const revokeObjectURL = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => undefined);

    class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      crossOrigin: string | null = null;
      set src(_value: string) {
        setTimeout(() => this.onload?.(), 0);
      }
    }
    vi.stubGlobal("Image", MockImage);

    const sameOriginImg = await loadExportImage("/icons/saint-quartz.png");
    expect(sameOriginImg).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      "/icons/saint-quartz.png",
      expect.objectContaining({ credentials: "include" }),
    );

    const externalImg = await loadExportImage(
      "https://static.atlasacademy.io/NA/Faces/f_7039000.png",
    );
    expect(externalImg).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      "https://static.atlasacademy.io/NA/Faces/f_7039000.png",
      expect.objectContaining({
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
      }),
    );

    expect(createObjectURL).toHaveBeenCalledTimes(2);
    expect(revokeObjectURL).toHaveBeenCalledTimes(2);
  });

  it("formats CanvasExportBlockedError with actionable copy and generic errors with fallback", () => {
    const blocked = new CanvasExportBlockedError();
    expect(formatCanvasExportError(blocked, "Fallback")).toContain(
      "canvas fingerprinting protection",
    );
    expect(formatCanvasExportError(new Error("boom"), "Fallback")).toBe(
      "Fallback",
    );
  });
});
