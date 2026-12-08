import { describe, expect, it, vi } from "vitest";
import { boundedGlobalExportLoader } from "~/server/services/global-export-source";
import { GLOBAL_EXPORT_LIMITS } from "~/shared/global-reconciliation-config";
const record = {
  id: 80002,
  type: "eventQuest",
  name: "Example",
  startedAt: 1508212800,
  endedAt: 1509508799,
  warIds: [9001],
};
describe("bounded Global export retrieval", () => {
  it("admits current JP-sized exports while retaining a finite cap", () => {
    expect(GLOBAL_EXPORT_LIMITS.maxBodyBytes).toBe(64 * 1024 * 1024);
    expect(GLOBAL_EXPORT_LIMITS.maxBodyBytes).toBeGreaterThan(42_024_240);
  });
  it("uses the fixed export with redirects and credentials disabled", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify([record])));
    const load = boundedGlobalExportLoader({ fetchFn });
    expect((await load("NA", { minimumRecords: 1 })).events).toHaveLength(1);
    expect(fetchFn).toHaveBeenCalledWith(
      "https://api.atlasacademy.io/export/NA/nice_event.json",
      expect.objectContaining({ redirect: "manual", credentials: "omit" }),
    );
  });
  it("rejects file inputs and cancelled batches without making a request", async () => {
    const fetchFn = vi.fn<typeof fetch>();
    const signal = AbortSignal.abort();
    const load = boundedGlobalExportLoader({ fetchFn, signal });
    expect(() => load("NA", { sourceFile: "/private/file" })).toThrow(
      "File inputs",
    );
    await expect(load("NA", { minimumRecords: 1 })).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
  });
  it("rejects oversized bodies even without a content-length header", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => new Response(JSON.stringify([record])));
    const load = boundedGlobalExportLoader({ fetchFn, maxBodyBytes: 2 });
    await expect(load("NA", { minimumRecords: 1 })).rejects.toThrow(
      "size limit",
    );
  });
});
