// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PlannerBackupControls } from "~/app/timeline/_components/planner-backup-controls";
import { createPlannerStatePayload } from "~/app/timeline/_lib/planner-state";
import { createRewardPreferences } from "~/app/timeline/_lib/reward-preferences";

describe("PlannerBackupControls reset flow", () => {
  afterEach(() => {
    cleanup();
  });

  const payload = createPlannerStatePayload({
    profile: null,
    rewardPreferences: createRewardPreferences(),
    summonSessions: [],
    wishlist: [],
    gssrRatings: {},
    destinyOrderPicks: {},
  });

  it("requires confirmation before calling onReset and leaves data untouched on cancel", () => {
    const onRestore = vi.fn();
    const onReset = vi.fn();

    render(
      <PlannerBackupControls
        payload={payload}
        onRestore={onRestore}
        onReset={onReset}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Reset planner" }));
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(onReset).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(onReset).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Reset planner" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm reset" }));
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toContain(
      "Planner data cleared.",
    );
  });

  it("explains cloud sync clearing when signed in", () => {
    const onReset = vi.fn();

    render(
      <PlannerBackupControls
        payload={payload}
        onRestore={vi.fn()}
        onReset={onReset}
        signedIn
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Reset planner" }));
    expect(screen.getByRole("alertdialog").textContent).toContain(
      "synced cloud copy",
    );
  });

  it("only requests persistent browser storage when the user clicks the button", async () => {
    const persisted = vi.fn(async () => false);
    const persist = vi.fn(async () => true);
    const originalStorage = navigator.storage;
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: { persisted, persist },
    });

    try {
      render(<PlannerBackupControls payload={payload} onRestore={vi.fn()} />);

      const protectButton = await screen.findByRole("button", {
        name: "Request persistent storage",
      });
      expect(persisted).toHaveBeenCalledTimes(1);
      expect(persist).not.toHaveBeenCalled();

      const infoButton = screen.getByRole("button", {
        name: "About persistent browser storage",
      });
      expect(infoButton.getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(infoButton);
      expect(infoButton.getAttribute("aria-expanded")).toBe("true");
      expect(screen.getByText(/manually clear site data/)).toBeTruthy();
      expect(screen.getByText(/Home Screen web apps/)).toBeTruthy();

      fireEvent.click(protectButton);
      expect(await screen.findByText("Persistent")).toBeTruthy();
      expect(
        screen.queryByText("Persistent storage is enabled in this browser."),
      ).toBeNull();
      expect(persist).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(navigator, "storage", {
        configurable: true,
        value: originalStorage,
      });
    }
  });
});
