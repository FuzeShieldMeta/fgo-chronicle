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
  onClose,
  onBack,
}: {
  signedIn: boolean;
  authError: boolean;
  onClose: () => void;
  onBack?: () => void;
}) {
  const [action, setAction] = useState<AccountAction>(null);

  async function beginSignIn() {
    setAction("SIGN_IN");
    try {
      await signIn("google", { redirectTo: "/timeline" });
    } finally {
      setAction(null);
    }
  }

  async function changeAccount() {
    setAction("SWITCH");
    try {
      await signOut({ redirect: false });
      await signIn(
        "google",
        { redirectTo: "/timeline" },
        { prompt: "select_account" },
      );
    } finally {
      setAction(null);
    }
  }

  async function leaveAccount() {
    setAction("SIGN_OUT");
    try {
      await signOut({ redirectTo: "/timeline" });
    } finally {
      setAction(null);
    }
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
        <div className="timeline-sync-actions">
          <button
            type="button"
            className="timeline-primary-button"
            disabled={action !== null}
            onClick={() => void changeAccount()}
          >
            {action === "SWITCH" ? "Opening Google…" : "Change Google account"}
          </button>
          <button
            type="button"
            className="timeline-sync-secondary-action"
            disabled={action !== null}
            onClick={() => void leaveAccount()}
          >
            {action === "SIGN_OUT" ? "Signing out…" : "Sign out"}
          </button>
        </div>
      ) : null}
    </TimelinePanel>
  );
}
