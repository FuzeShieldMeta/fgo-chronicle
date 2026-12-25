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
import type { ServantLinkPreference } from "~/shared/featured-servants";

export const servantLinkPreferenceStorageKey =
  "fgo-chronicle:servant-link-preference:v1";

export function parseServantLinkPreference(
  raw: string | null | undefined,
): ServantLinkPreference {
  return raw === "fandom" ? "fandom" : "atlas";
}

type ServantLinkPreferenceContextValue = {
  preference: ServantLinkPreference;
  setPreference: (next: ServantLinkPreference) => void;
};

const defaultContextValue: ServantLinkPreferenceContextValue = {
  preference: "atlas",
  setPreference: () => undefined,
};

const ServantLinkPreferenceContext =
  createContext<ServantLinkPreferenceContextValue>(defaultContextValue);

export function ServantLinkPreferenceProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [preference, setPreferenceState] =
    useState<ServantLinkPreference>("atlas");

  useEffect(() => {
    try {
      setPreferenceState(
        parseServantLinkPreference(
          window.localStorage.getItem(servantLinkPreferenceStorageKey),
        ),
      );
    } catch {
      setPreferenceState("atlas");
    }

    function followStorage(event: StorageEvent) {
      if (event.key !== servantLinkPreferenceStorageKey && event.key !== null) {
        return;
      }
      if (event.storageArea && event.storageArea !== window.localStorage) {
        return;
      }
      setPreferenceState(parseServantLinkPreference(event.newValue));
    }

    window.addEventListener("storage", followStorage);
    return () => {
      window.removeEventListener("storage", followStorage);
    };
  }, []);

  const setPreference = useCallback((next: ServantLinkPreference) => {
    setPreferenceState(next);
    try {
      window.localStorage.setItem(servantLinkPreferenceStorageKey, next);
    } catch {
      // Keep the current page usable when browser storage is blocked.
    }
  }, []);

  const value = useMemo(
    () => ({ preference, setPreference }),
    [preference, setPreference],
  );

  return (
    <ServantLinkPreferenceContext.Provider value={value}>
      {children}
    </ServantLinkPreferenceContext.Provider>
  );
}

export function useServantLinkPreference() {
  return useContext(ServantLinkPreferenceContext);
}

export function ServantLinkPreferenceCheckbox() {
  const { preference, setPreference } = useServantLinkPreference();

  return (
    <label className="summon-checkbox-field">
      <input
        type="checkbox"
        checked={preference === "fandom"}
        onChange={(event) =>
          setPreference(event.target.checked ? "fandom" : "atlas")
        }
      />
      Prefer Fandom Wiki for Servant links
    </label>
  );
}
