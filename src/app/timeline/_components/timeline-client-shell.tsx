"use client";

import { useEffect, useState, type ComponentProps } from "react";

import { TimelineSchedule } from "./timeline-schedule";
import { TimelineSettingsProvider } from "./timeline-settings";

type TimelineScheduleProps = Omit<
  ComponentProps<typeof TimelineSchedule>,
  "user" | "authError"
>;

type ClientSessionResponse = {
  user?: {
    id?: unknown;
  };
} | null;

export function TimelineClientShell(props: TimelineScheduleProps) {
  const [user, setUser] = useState<{ id: string } | null>(null);
  const [authError, setAuthError] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("error")) {
      setAuthError(true);
    }

    const controller = new AbortController();
    void fetch("/api/auth/session", {
      credentials: "same-origin",
      signal: controller.signal,
    })
      .then((res) =>
        res.ok ? (res.json() as Promise<ClientSessionResponse>) : null,
      )
      .then((session) => {
        const id = session?.user?.id;
        if (typeof id === "string" && id.length > 0) {
          setUser({ id });
        }
      })
      .catch(() => {
        // Ignore aborted or offline session checks; anonymous mode remains active.
      });

    return () => controller.abort();
  }, []);

  return (
    <TimelineSettingsProvider authError={authError}>
      <main id="main-content" className="timeline-page">
        <TimelineSchedule {...props} user={user} authError={authError} />
      </main>
    </TimelineSettingsProvider>
  );
}
