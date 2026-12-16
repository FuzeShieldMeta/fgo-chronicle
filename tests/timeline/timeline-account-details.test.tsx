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
  it("warns before switching accounts when unsynced changes exist and avoids premature signOut", async () => {
    const onBeforeSignOut = vi.fn();
    render(
      <TimelineAccountDetails
        signedIn
        authError={false}
        hasUnsyncedChanges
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
      expect(signInMock).toHaveBeenCalledWith(
        "google",
        { redirectTo: "/timeline" },
        { prompt: "select_account" },
      );
    });
    expect(signOutMock).not.toHaveBeenCalled();
  });

  it("clears local account state before signing out", async () => {
    const onBeforeSignOut = vi.fn();
    render(
      <TimelineAccountDetails
        signedIn
        authError={false}
        hasUnsyncedChanges={false}
        onBeforeSignOut={onBeforeSignOut}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => {
      expect(onBeforeSignOut).toHaveBeenCalledTimes(1);
      expect(signOutMock).toHaveBeenCalledWith({ redirectTo: "/timeline" });
    });
  });
});
