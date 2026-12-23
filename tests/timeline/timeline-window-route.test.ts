import superjson from "superjson";
import { describe, expect, it, vi } from "vitest";

import { handleTimelineWindowRequest } from "~/server/services/timeline-window-route";

function offsetDay(days: number) {
  const value = new Date();
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function currentDay() {
  return offsetDay(0);
}

describe("handleTimelineWindowRequest", () => {
  it("allows Vercel Edge caching with stale-while-revalidate on public window responses", async () => {
    const window = {
      index: 1,
      fromDay: "2026-10-14",
      throughDay: "2027-01-13",
      entries: [],
      incomeContributions: [],
    };
    const getWindow = vi.fn().mockResolvedValue(window);
    const request = new Request(
      `https://example.com/api/timeline/window?scheduleStartDay=${currentDay()}&index=1`,
    );

    const response = await handleTimelineWindowRequest(request, { getWindow });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(
      "public, max-age=60, s-maxage=21600, stale-while-revalidate=86400",
    );
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
    expect(superjson.parse(await response.text())).toEqual(window);
    expect(getWindow).toHaveBeenCalledWith({
      scheduleStartDay: currentDay(),
      index: 1,
    });
  });

  it.each([
    "https://example.com/api/timeline/window",
    `https://example.com/api/timeline/window?scheduleStartDay=${currentDay()}&index=nope`,
    "https://example.com/api/timeline/window?scheduleStartDay=2020-01-01&index=0",
    `https://example.com/api/timeline/window?scheduleStartDay=${offsetDay(-2)}&index=0`,
    `https://example.com/api/timeline/window?scheduleStartDay=${offsetDay(2)}&index=0`,
  ])("rejects invalid public input without caching it", async (url) => {
    const getWindow = vi.fn();

    const response = await handleTimelineWindowRequest(new Request(url), {
      getWindow,
    });

    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
    expect(getWindow).not.toHaveBeenCalled();
  });

  it("does not cache a server failure", async () => {
    const response = await handleTimelineWindowRequest(
      new Request(
        `https://example.com/api/timeline/window?scheduleStartDay=${currentDay()}&index=1`,
      ),
      {
        getWindow: vi.fn().mockRejectedValue(new Error("database unavailable")),
      },
    );

    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
  });
});
