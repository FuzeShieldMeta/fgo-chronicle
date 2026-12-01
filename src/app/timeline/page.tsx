import { TimelineSettingsProvider } from "~/app/timeline/_components/timeline-settings";

import { TimelineSchedule } from "~/app/timeline/_components/timeline-schedule";
import { TimelineAppBar } from "./_components/timeline-app-bar";
import { timelineWindows } from "~/app/timeline/_lib/progressive-timeline";
import { auth } from "~/server/auth";
import {
  getCachedTimelineStories,
  getCachedTimelineWindow,
} from "~/server/api/routers/timeline";

export default async function TimelinePage({
  searchParams,
}: {
  searchParams?: Promise<{ error?: string }>;
}) {
  const now = new Date();
  const scheduleStartDay = now.toISOString().slice(0, 10);
  const windows = timelineWindows(scheduleStartDay);
  const scheduleEndDay = windows.at(-1)!.throughDay;
  const [initialWindow, stories, session] = await Promise.all([
    getCachedTimelineWindow({ scheduleStartDay, index: 0 }),
    getCachedTimelineStories(),
    auth(),
  ]);
  const initialCalendar = {
    today: scheduleStartDay,
    timeZone: "UTC",
  };
  const authError = Boolean((await searchParams)?.error);
  return (
    <TimelineSettingsProvider authError={authError}>
      <main id="main-content" className="timeline-page">
        <TimelineAppBar />

        <TimelineSchedule
          stories={stories}
          initialWindow={initialWindow}
          scheduleStartDay={scheduleStartDay}
          scheduleEndDay={scheduleEndDay}
          initialCalendar={initialCalendar}
          user={
            session?.user
              ? {
                  id: session.user.id,
                }
              : null
          }
          authError={authError}
        />
      </main>
    </TimelineSettingsProvider>
  );
}
