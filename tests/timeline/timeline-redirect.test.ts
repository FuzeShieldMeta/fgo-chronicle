import { beforeEach, describe, expect, it, vi } from "vitest";

const { redirectMock } = vi.hoisted(() => ({
  redirectMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
}));

import TimelineRedirectPage from "~/app/timeline/page";

describe("TimelineRedirectPage", () => {
  beforeEach(() => {
    redirectMock.mockReset();
  });

  it("redirects /timeline to / when there are no query parameters", async () => {
    await TimelineRedirectPage({ searchParams: Promise.resolve({}) });

    expect(redirectMock).toHaveBeenCalledWith("/");
  });

  it("preserves single and repeated query parameters when redirecting to /", async () => {
    await TimelineRedirectPage({
      searchParams: Promise.resolve({
        error: "OAuthAccountNotLinked",
        tag: ["a", "b"],
        ignored: undefined,
      }),
    });

    expect(redirectMock).toHaveBeenCalledWith(
      "/?error=OAuthAccountNotLinked&tag=a&tag=b",
    );
  });
});
