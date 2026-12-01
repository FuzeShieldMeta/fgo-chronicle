import { TimelineAppBar } from "./_components/timeline-app-bar";

export default function TimelineLoading() {
  return (
    <main className="timeline-page" aria-busy="true">
      <TimelineAppBar />

      <section className="timeline-preparing">
        <div className="timeline-progress" aria-hidden="true" />
        <p>Loading schedule…</p>
      </section>
    </main>
  );
}
