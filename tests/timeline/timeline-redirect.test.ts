import { beforeEach, describe, expect, it, vi } from "vitest";

const { permanentRedirectMock } = vi.hoisted(() => ({
  permanentRedirectMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  permanentRedirect: permanentRedirectMock,
}));

import TimelineRedirectPage from "~/app/timeline/page";

describe("TimelineRedirectPage", () => {
  beforeEach(() => {
    permanentRedirectMock.mockReset();
  });

  it("permanently redirects /timeline to / when there are no query parameters", async () => {
    await TimelineRedirectPage({ searchParams: Promise.resolve({}) });

    expect(permanentRedirectMock).toHaveBeenCalledWith("/");
  });

  it("preserves single and repeated query parameters when redirecting to /", async () => {
    await TimelineRedirectPage({
      searchParams: Promise.resolve({
        error: "OAuthAccountNotLinked",
        tag: ["a", "b"],
        ignored: undefined,
      }),
    });

    expect(permanentRedirectMock).toHaveBeenCalledWith(
      "/?error=OAuthAccountNotLinked&tag=a&tag=b",
    );
  });
});
