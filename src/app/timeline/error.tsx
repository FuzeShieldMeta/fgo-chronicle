"use client";

import { TimelineAppBar } from "./_components/timeline-app-bar";

export default function TimelineError({ reset }: { reset: () => void }) {
  return (
    <main className="timeline-page">
      <TimelineAppBar />

      <section className="timeline-empty" role="alert">
        <h2>The schedule could not load</h2>
        <p>Check the connection, then try again.</p>
        <button type="button" className="timeline-retry" onClick={reset}>
          Try again
        </button>
      </section>
    </main>
  );
}
