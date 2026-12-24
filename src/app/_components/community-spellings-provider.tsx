"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  communitySpellingsStorageKey,
  formatServantDisplayName,
  parseCommunitySpellings,
} from "~/shared/community-spellings";

type CommunitySpellingsContextValue = {
  enabled: boolean;
  setEnabled: (next: boolean) => void;
  formatServantName: (officialName: string) => string;
};

const defaultContextValue: CommunitySpellingsContextValue = {
  enabled: false,
  setEnabled: () => undefined,
  formatServantName: (officialName) => officialName,
};

const CommunitySpellingsContext =
  createContext<CommunitySpellingsContextValue>(defaultContextValue);

export function CommunitySpellingsProvider({
  children,
}: {
  children: ReactNode;
}) {
  // Start false during SSR and initial hydration so server HTML remains canonical
  // with zero hydration mismatches; apply the saved preference (default: true) on mount.
  const [enabled, setEnabledState] = useState(false);

  useEffect(() => {
    try {
      setEnabledState(
        parseCommunitySpellings(
          window.localStorage.getItem(communitySpellingsStorageKey),
        ),
      );
    } catch {
      setEnabledState(true);
    }

    function followStorage(event: StorageEvent) {
      if (event.key !== communitySpellingsStorageKey && event.key !== null) {
        return;
      }
      if (event.storageArea && event.storageArea !== window.localStorage) {
        return;
      }
      setEnabledState(parseCommunitySpellings(event.newValue));
    }

    window.addEventListener("storage", followStorage);
    return () => {
      window.removeEventListener("storage", followStorage);
    };
  }, []);

  const setEnabled = useCallback((next: boolean) => {
    setEnabledState(next);
    try {
      window.localStorage.setItem(
        communitySpellingsStorageKey,
        next ? "true" : "false",
      );
    } catch {
      // Keep the current page usable when browser storage is blocked.
    }
  }, []);

  const formatServantName = useCallback(
    (officialName: string) => formatServantDisplayName(officialName, enabled),
    [enabled],
  );

  const value = useMemo(
    () => ({ enabled, setEnabled, formatServantName }),
    [enabled, setEnabled, formatServantName],
  );

  return (
    <CommunitySpellingsContext.Provider value={value}>
      {children}
    </CommunitySpellingsContext.Provider>
  );
}

export function useCommunitySpellings() {
  return useContext(CommunitySpellingsContext);
}

export function CommunitySpellingsToggle() {
  const { enabled, setEnabled } = useCommunitySpellings();

  return (
    <div className="timeline-settings-subsection">
      <h4>Servant names</h4>
      <div className="timeline-settings-checkbox-list">
        <label className="summon-checkbox-field">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
          />
          Community spellings (Artoria, Barghest, and more)
        </label>
      </div>
    </div>
  );
}
