"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";
import Link from "next/link";
import { AppearanceControl } from "~/app/_components/appearance-control";
import { kofiSupportUrl } from "~/app/_lib/support";
import { formatCalendarDay } from "../_lib/schedule-date";
import { TimelinePanel } from "./timeline-panel";
import { TimelinePanelHeader } from "./timeline-panel-header";

type SettingsPanel = "settings" | "account" | "help" | null;

const SettingsContext = createContext<{
  panel: SettingsPanel;
  setPanel: Dispatch<SetStateAction<SettingsPanel>>;
  closePanel: (panel: Exclude<SettingsPanel, null>) => void;
}>({ panel: null, setPanel: () => undefined, closePanel: () => undefined });

export function TimelineSettingsProvider({
  children,
  authError = false,
}: {
  children: ReactNode;
  authError?: boolean;
}) {
  const [panel, setPanel] = useState<SettingsPanel>(
    authError ? "account" : null,
  );
  useEffect(() => {
    if (authError) setPanel("account");
  }, [authError]);
  const closePanel = useCallback((expected: Exclude<SettingsPanel, null>) => {
    setPanel((current) => (current === expected ? null : current));
  }, []);
  return (
    <SettingsContext.Provider value={{ panel, setPanel, closePanel }}>
      {children}
    </SettingsContext.Provider>
  );
}

export const useTimelineSettings = () => useContext(SettingsContext);

export function TimelineSettingsDetails({
  signedIn,
  onClose,
  returnFocusRef,
  timelineDisplay,
  forecastProfile,
  backupControls,
  lastCheckedAt,
}: {
  signedIn: boolean;
  onClose: () => void;
  returnFocusRef?: RefObject<string | null>;
  timelineDisplay?: ReactNode;
  forecastProfile?: ReactNode;
  backupControls?: ReactNode;
  lastCheckedAt?: Date;
}) {
  const { setPanel } = useTimelineSettings();
  const validLastCheckedAt =
    lastCheckedAt && !Number.isNaN(lastCheckedAt.getTime())
      ? lastCheckedAt
      : null;
  const lastCheckedDay = validLastCheckedAt
    ? validLastCheckedAt.toISOString().slice(0, 10)
    : null;
  useLayoutEffect(() => {
    const targetId = returnFocusRef?.current;
    if (!targetId) return;
    returnFocusRef.current = null;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const target = document.getElementById(targetId);
        if (!target) return;
        target.scrollIntoView({ block: "start" });
        target.focus();
      });
    });
  }, [returnFocusRef]);
  return (
    <TimelinePanel
      className="timeline-settings-details"
      aria-labelledby="timeline-settings-heading"
    >
      <TimelinePanelHeader
        title="Settings"
        headingId="timeline-settings-heading"
        onClose={onClose}
      />
      <section className="timeline-detail-section timeline-settings-sync-strip">
        {signedIn ? (
          <div className="timeline-settings-sync-row">
            <div className="timeline-settings-sync-heading">
              <h3>Cloud sync</h3>
              <span
                className="timeline-persistence-badge"
                data-state="persisted"
              >
                Active
              </span>
            </div>
            <button
              id="timeline-account-button"
              type="button"
              className="timeline-tonal-button"
              onClick={() => setPanel("account")}
            >
              Manage account
            </button>
          </div>
        ) : (
          <>
            <h3>Cloud sync</h3>
            <p>
              Back up your planner and sync across devices. Only an account ID
              is saved, with no access to your email or Google Drive.
            </p>
            <div className="timeline-backup-button-row">
              <button
                id="timeline-account-button"
                type="button"
                className="timeline-primary-button"
                onClick={() => setPanel("account")}
              >
                Sign in with Google
              </button>
            </div>
          </>
        )}
      </section>
      <section className="timeline-detail-section">
        <h3>Timeline &amp; appearance</h3>
        <div className="timeline-display-settings">
          <div className="timeline-settings-subsection">
            <h4>Appearance</h4>
            <AppearanceControl variant="segmented" />
          </div>
          {timelineDisplay}
        </div>
      </section>
      {forecastProfile ? (
        <section className="timeline-detail-section">
          <h3 id="timeline-forecast-profile-heading" tabIndex={-1}>
            Forecast profile
          </h3>
          {forecastProfile}
        </section>
      ) : null}
      {backupControls ? (
        <section className="timeline-detail-section">
          <h3>Local backup &amp; reset</h3>
          {backupControls}
        </section>
      ) : null}
      <section className="timeline-detail-section timeline-settings-about">
        <h3>Tools, help &amp; about</h3>
        <div className="timeline-backup-button-row">
          <Link href="/servants" className="timeline-tonal-button">
            Servant directory
          </Link>
          <Link href="/pity-calculator" className="timeline-tonal-button">
            Pity calculator
          </Link>
          <Link
            href={`/schedule/${(validLastCheckedAt ?? new Date()).getUTCFullYear()}`}
            className="timeline-tonal-button"
          >
            Yearly schedule
          </Link>
          <Link href="/methodology" className="timeline-tonal-button">
            Methodology
          </Link>
          <button
            id="timeline-methodology-button"
            type="button"
            className="timeline-tonal-button"
            onClick={() => setPanel("help")}
          >
            How the forecast works
          </button>
        </div>
        <p className="timeline-settings-about-blurb">
          FGO Chronicle is an independent, ad-free planner for the FGO Global
          community. If it helps you save for your favourites, you can help
          cover hosting and maintenance costs.
        </p>
        <div className="timeline-backup-button-row">
          <a
            href={kofiSupportUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="timeline-tonal-button timeline-kofi-button"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 8h1a4 4 0 0 1 0 8h-1" />
              <path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" />
              <path d="M9 12.5c0-1 1-1.5 1.7-.8l.3.3.3-.3c.7-.7 1.7-.2 1.7.8 0 1.2-2 2.5-2 2.5s-2-1.3-2-2.5z" />
            </svg>
            Support on Ko-fi
          </a>
        </div>
        <p className="timeline-settings-footer-meta">
          {lastCheckedDay ? (
            <>
              Schedule data updated{" "}
              <time dateTime={lastCheckedDay}>
                {formatCalendarDay(lastCheckedDay)}
              </time>
              {" · "}
            </>
          ) : null}
          <Link href="/privacy">Privacy policy</Link>
        </p>
      </section>
    </TimelinePanel>
  );
}
