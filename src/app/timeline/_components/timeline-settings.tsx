"use client";

import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useState,
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";
import { AppearanceControl } from "~/app/_components/appearance-control";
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
  useLayoutEffect(() => {
    const targetId = returnFocusRef?.current;
    if (!targetId) return;
    returnFocusRef.current = null;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => document.getElementById(targetId)?.focus());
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
      <section className="timeline-detail-section">
        <h3>Appearance</h3>
        <AppearanceControl />
      </section>
      {timelineDisplay ? (
        <section className="timeline-detail-section">
          <h3>Timeline display</h3>
          {timelineDisplay}
        </section>
      ) : null}
      {forecastProfile ? (
        <section className="timeline-detail-section">
          <h3 id="timeline-forecast-profile-heading" tabIndex={-1}>
            Forecast profile
          </h3>
          {forecastProfile}
        </section>
      ) : null}
      <section className="timeline-detail-section">
        <h3>Data and sync</h3>
        {signedIn ? null : <p>Sign in to use your planner on other devices.</p>}
        <button
          id="timeline-account-button"
          type="button"
          className="timeline-tonal-button"
          onClick={() => setPanel("account")}
        >
          {signedIn ? "Manage account" : "Sign-in options"}
        </button>
        {backupControls}
      </section>
      <section className="timeline-detail-section">
        <h3>Help</h3>
        {lastCheckedAt ? (
          <p>
            Schedule data updated{" "}
            <time dateTime={lastCheckedAt.toISOString().slice(0, 10)}>
              {lastCheckedAt.toISOString().slice(0, 10)}
            </time>
          </p>
        ) : null}
        <button
          id="timeline-methodology-button"
          type="button"
          className="timeline-tonal-button"
          onClick={() => setPanel("help")}
        >
          How the forecast works
        </button>
      </section>
    </TimelinePanel>
  );
}
