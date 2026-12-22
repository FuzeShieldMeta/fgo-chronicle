"use client";

import Link from "next/link";
import { signIn, signOut } from "next-auth/react";
import { useState } from "react";
import { TimelinePanel } from "./timeline-panel";
import { TimelinePanelHeader } from "./timeline-panel-header";

type AccountAction = "SIGN_IN" | "SWITCH" | "SIGN_OUT" | null;

export type TimelineAccountUser = { id: string };

export function TimelineAccountDetails({
  signedIn,
  authError,
  hasUnsyncedChanges = false,
  onPrepareAccountAction,
  onCancelAccountAction,
  onBeforeSignOut,
  onNavigate,
  onClose,
  onBack,
}: {
  signedIn: boolean;
  authError: boolean;
  hasUnsyncedChanges?: boolean;
  onPrepareAccountAction?: () => Promise<void> | void;
  onCancelAccountAction?: () => void;
  onBeforeSignOut?: () => Promise<void> | void;
  onNavigate?: (url: string) => void;
  onClose: () => void;
  onBack?: () => void;
}) {
  const [action, setAction] = useState<AccountAction>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState<
    "SWITCH" | "SIGN_OUT" | null
  >(null);

  async function beginSignIn() {
    setAction("SIGN_IN");
    try {
      await signIn("google", { redirectTo: "/timeline" });
    } finally {
      setAction(null);
    }
  }

  async function runAccountSwitch() {
    setPendingConfirmation(null);
    setAction("SWITCH");
    try {
      await onPrepareAccountAction?.();
      // Terminate the current database session before launching OAuth so Auth.js
      // does not link the next Google account onto the previous User record or
      // fail with OAuthAccountNotLinked. Local state stays intact and stamped with
      // the previous account's owner ID for clean isolation on return.
      await signOut({ redirect: false });
      await signIn(
        "google",
        { redirectTo: "/timeline" },
        { prompt: "select_account" },
      );
    } catch {
      onCancelAccountAction?.();
    } finally {
      setAction(null);
    }
  }

  async function runSignOut() {
    setPendingConfirmation(null);
    setAction("SIGN_OUT");
    try {
      await onPrepareAccountAction?.();
      await signOut({ redirect: false });
      await onBeforeSignOut?.();
      if (onNavigate) {
        onNavigate("/timeline");
      } else {
        window.location.assign("/timeline");
      }
    } catch {
      onCancelAccountAction?.();
    } finally {
      setAction(null);
    }
  }

  function requestAccountSwitch() {
    if (hasUnsyncedChanges) {
      setPendingConfirmation("SWITCH");
      return;
    }
    void runAccountSwitch();
  }

  function requestSignOut() {
    if (hasUnsyncedChanges) {
      setPendingConfirmation("SIGN_OUT");
      return;
    }
    void runSignOut();
  }

  return (
    <TimelinePanel
      className="timeline-sync-details"
      aria-labelledby="timeline-account-heading"
    >
      <TimelinePanelHeader
        title="Account and sync"
        headingId="timeline-account-heading"
        onClose={onClose}
        back={
          onBack ? { label: "Back to settings", onClick: onBack } : undefined
        }
      />

      {signedIn ? (
        <p className="timeline-sync-lead">
          Your planner syncs while you use the timeline.
        </p>
      ) : (
        <>
          <p className="timeline-sync-lead">
            Sign in to use your balances, reward overrides and summon plans on
            another browser or device.
          </p>
          <p className="timeline-sync-storage-note">
            Without an account, your planner is saved only in this browser.
            Clearing site data or resetting the browser can remove it.
          </p>
        </>
      )}

      {authError ? (
        <p className="timeline-sync-error" role="alert">
          Google sign-in did not finish. Your planner is still saved in this
          browser. Try again.
        </p>
      ) : null}

      {!signedIn ? (
        <>
          <button
            type="button"
            className="timeline-primary-button timeline-sync-sign-in"
            disabled={action !== null}
            aria-busy={action === "SIGN_IN" || undefined}
            onClick={() => void beginSignIn()}
          >
            {action === "SIGN_IN" ? "Opening Google…" : "Continue with Google"}
          </button>
          <div className="timeline-sync-privacy">
            <section>
              <h3>What Google shares</h3>
              <p>
                Google sends an account-specific identifier and your primary
                email address during sign-in. FGO Chronicle keeps the identifier
                but does not save your email address.
              </p>
            </section>
            <section>
              <h3>What the app can access</h3>
              <p>
                FGO Chronicle does not request access to Google Drive, Gmail,
                contacts, calendars, or other Google services.
              </p>
            </section>
            <section>
              <h3>What is stored</h3>
              <p>
                When you sign in, FGO Chronicle stores your planner data, an
                internal user ID, Google&apos;s account-specific identifier, and
                a login session. It does not store your Google name, email
                address, profile photo, or Google access tokens.
              </p>
            </section>
            <section>
              <p>
                <Link href="/privacy">Read the full privacy policy</Link>
              </p>
            </section>
          </div>
        </>
      ) : null}

      {signedIn ? (
        pendingConfirmation ? (
          <div className="timeline-reset-confirm" role="alert">
            <p>
              {pendingConfirmation === "SIGN_OUT"
                ? "You have local planner changes that have not synced to your account yet. Signing out will clear this account's local copy from this browser."
                : "You have local planner changes that have not synced to your account yet. Switching accounts will replace this browser's local copy with the next account."}
            </p>
            <div className="timeline-sync-actions">
              <button
                type="button"
                className="timeline-sync-secondary-action timeline-danger-button"
                disabled={action !== null}
                onClick={() =>
                  void (pendingConfirmation === "SIGN_OUT"
                    ? runSignOut()
                    : runAccountSwitch())
                }
              >
                {pendingConfirmation === "SIGN_OUT"
                  ? "Sign out anyway"
                  : "Continue switching"}
              </button>
              <button
                type="button"
                className="timeline-sync-secondary-action"
                disabled={action !== null}
                onClick={() => setPendingConfirmation(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="timeline-sync-actions">
            <button
              type="button"
              className="timeline-primary-button"
              disabled={action !== null}
              aria-busy={action === "SWITCH" || undefined}
              onClick={requestAccountSwitch}
            >
              {action === "SWITCH"
                ? "Opening Google…"
                : "Change Google account"}
            </button>
            <button
              type="button"
              className="timeline-sync-secondary-action"
              disabled={action !== null}
              aria-busy={action === "SIGN_OUT" || undefined}
              onClick={requestSignOut}
            >
              {action === "SIGN_OUT" ? "Signing out…" : "Sign out"}
            </button>
          </div>
        )
      ) : null}
    </TimelinePanel>
  );
}
