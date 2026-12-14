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
});
