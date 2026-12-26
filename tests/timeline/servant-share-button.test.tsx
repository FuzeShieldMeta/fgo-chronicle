// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ServantShareButton } from "~/app/timeline/_components/servant-share-button";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("ServantShareButton", () => {
  it("copies the canonical /servants/[slug] URL, stops propagation, and shows Copied confirmation", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const parentClick = vi.fn();

    render(
      <div onClick={parentClick}>
        <ServantShareButton
          servantId={284}
          servantName="Altria Caster"
          variant="pill"
          label="Share banners"
        />
      </div>,
    );

    const button = screen.getByRole("button", {
      name: "Copy link to Altria Caster upcoming banners",
    });

    await act(async () => {
      fireEvent.click(button);
      await Promise.resolve();
    });

    expect(parentClick).not.toHaveBeenCalled();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(
      `${window.location.origin}/servants/284-altria-caster`,
    );
    expect(screen.getByText("Copied")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(
      "Copied Altria Caster banners link",
    );

    act(() => {
      vi.advanceTimersByTime(1800);
    });

    expect(screen.getByText("Share banners")).toBeTruthy();
  });

  it("handles clipboard errors gracefully and falls back without throwing", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("Permission denied"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const share = vi.fn().mockRejectedValue(new Error("Share cancelled"));
    Object.defineProperty(navigator, "share", {
      value: share,
      configurable: true,
    });

    render(
      <ServantShareButton
        servantId={314}
        servantName="Koyanskaya of Light"
        variant="icon"
      />,
    );

    const button = screen.getByRole("button", {
      name: "Copy link to Koyanskaya of Light upcoming banners",
    });

    await act(async () => {
      fireEvent.click(button);
      await Promise.resolve();
    });

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toContain(
      "Koyanskaya of Light banners link",
    );
  });

  it("formats accessible share labels with CommunitySpellingsProvider when enabled", async () => {
    const { CommunitySpellingsProvider } =
      await import("~/app/_components/community-spellings-provider");

    render(
      <CommunitySpellingsProvider>
        <ServantShareButton
          servantId={2}
          servantName="Altria Pendragon"
          variant="icon"
        />
      </CommunitySpellingsProvider>,
    );

    const button = await screen.findByRole("button", {
      name: "Copy link to Artoria Pendragon upcoming banners",
    });
    expect(button).toBeTruthy();
  });
});
