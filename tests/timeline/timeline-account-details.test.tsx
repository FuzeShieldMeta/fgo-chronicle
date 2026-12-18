// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { TimelineAccountDetails } from "~/app/timeline/_components/timeline-account-details";

const { signInMock, signOutMock } = vi.hoisted(() => ({
  signInMock: vi.fn(),
  signOutMock: vi.fn(),
}));

vi.mock("next-auth/react", () => ({
  signIn: signInMock,
  signOut: signOutMock,
}));

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    };
  }
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("TimelineAccountDetails", () => {
  it("warns before switching accounts when unsynced changes exist and signs out cleanly before Google OAuth", async () => {
    const onPrepareAccountAction = vi.fn();
    const onBeforeSignOut = vi.fn();
    render(
      <TimelineAccountDetails
        signedIn
        authError={false}
        hasUnsyncedChanges
        onPrepareAccountAction={onPrepareAccountAction}
        onBeforeSignOut={onBeforeSignOut}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Change Google account" }),
    );
    expect(signOutMock).not.toHaveBeenCalled();
    expect(signInMock).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain(
      "have not synced to your account yet",
    );

    fireEvent.click(screen.getByRole("button", { name: "Continue switching" }));
    await waitFor(() => {
      expect(onPrepareAccountAction).toHaveBeenCalledTimes(1);
      expect(signOutMock).toHaveBeenCalledWith({ redirect: false });
      expect(signInMock).toHaveBeenCalledWith(
        "google",
        { redirectTo: "/timeline" },
        { prompt: "select_account" },
      );
    });
    expect(onBeforeSignOut).not.toHaveBeenCalled();
  });

  it("suspends sync, signs out, then clears local account state", async () => {
    const order: string[] = [];
    const onPrepareAccountAction = vi.fn(() => {
      order.push("prepare");
    });
    signOutMock.mockImplementationOnce(async () => {
      order.push("signOut");
      return { url: "/timeline" };
    });
    const onBeforeSignOut = vi.fn(() => {
      order.push("clearLocal");
    });
    const onNavigate = vi.fn(() => {
      order.push("navigate");
    });
    render(
      <TimelineAccountDetails
        signedIn
        authError={false}
        hasUnsyncedChanges={false}
        onPrepareAccountAction={onPrepareAccountAction}
        onBeforeSignOut={onBeforeSignOut}
        onNavigate={onNavigate}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => {
      expect(order).toEqual(["prepare", "signOut", "clearLocal", "navigate"]);
      expect(signOutMock).toHaveBeenCalledWith({ redirect: false });
      expect(onNavigate).toHaveBeenCalledWith("/timeline");
    });
  });
});
