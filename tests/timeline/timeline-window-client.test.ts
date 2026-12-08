import superjson from "superjson";
import { describe, expect, it, vi } from "vitest";

import { fetchTimelineWindow } from "~/app/timeline/_lib/timeline-window-client";

describe("fetchTimelineWindow", () => {
  it("requests and decodes the public timeline route", async () => {
    const window = {
      index: 1,
      fromDay: "2026-10-14",
      throughDay: "2027-01-13",
      entries: [],
      incomeContributions: [],
    };
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(superjson.stringify(window), { status: 200 }),
      );

    await expect(
      fetchTimelineWindow(
        { scheduleStartDay: "2026-09-14", index: 1 },
        { request },
      ),
    ).resolves.toEqual(window);
    expect(request).toHaveBeenCalledWith(
      "/api/timeline/window?scheduleStartDay=2026-09-14&index=1",
      expect.objectContaining({ headers: { accept: "application/json" } }),
    );
  });

  it("rejects an unsuccessful response", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 503 }));

    await expect(
      fetchTimelineWindow(
        { scheduleStartDay: "2026-09-14", index: 1 },
        { request },
      ),
    ).rejects.toThrow("Timeline window request failed with status 503.");
  });
});
