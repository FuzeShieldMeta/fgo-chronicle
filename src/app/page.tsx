import storyChapters from "~/data/story-chapters.json";
import { TimelineClientShell } from "~/app/timeline/_components/timeline-client-shell";
import { timelineWindows } from "~/app/timeline/_lib/progressive-timeline";
import {
  getCachedTimelineStories,
  getCachedTimelineWindow,
} from "~/server/api/routers/timeline";

export const revalidate = 21600;

export default async function HomePage() {
  const now = new Date();
  const scheduleStartDay = now.toISOString().slice(0, 10);
  const windows = timelineWindows(scheduleStartDay);
  const firstWindow = windows[0]!;
  const scheduleEndDay = windows.at(-1)!.throughDay;

  const fallbackWindow: Awaited<ReturnType<typeof getCachedTimelineWindow>> = {
    ...firstWindow,
    entries: [],
    incomeContributions: [],
  };

  // Run sequentially so tight PgBouncer pools (connection_limit=1) are not
  // contended during build-time prerendering or ISR revalidation.
  const initialWindow = await getCachedTimelineWindow({
    scheduleStartDay,
    index: 0,
  }).catch((error) => {
    if (process.env.SKIP_ENV_VALIDATION === "1") return fallbackWindow;
    throw error;
  });

  const stories = await getCachedTimelineStories().catch((error) => {
    if (process.env.SKIP_ENV_VALIDATION === "1") return storyChapters;
    throw error;
  });

  const initialCalendar = {
    today: scheduleStartDay,
    timeZone: "UTC",
  };

  return (
    <TimelineClientShell
      stories={stories}
      initialWindow={initialWindow}
      scheduleStartDay={scheduleStartDay}
      scheduleEndDay={scheduleEndDay}
      initialCalendar={initialCalendar}
    />
  );
}
