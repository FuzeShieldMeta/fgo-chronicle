import type { ReactNode } from "react";

export function TimelineAppBar({ children }: { children?: ReactNode }) {
  return (
    <header className="timeline-app-bar">
      <span className="timeline-brand-mark" aria-hidden="true" />
      <h1 className="timeline-app-title">FGO Chronicle</h1>
      {children}
    </header>
  );
}
