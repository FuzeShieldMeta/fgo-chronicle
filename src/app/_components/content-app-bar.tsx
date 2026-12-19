import Link from "next/link";
import { AppearanceControl } from "./appearance-control";

export function ContentAppBar({
  href = "/",
  label = "Open planner →",
}: {
  href?: string;
  label?: string;
}) {
  return (
    <header className="content-app-bar">
      <Link className="content-brand" href="/" aria-label="FGO Chronicle home">
        <span className="timeline-brand-mark" aria-hidden="true" />
        <span>FGO Chronicle</span>
      </Link>
      <div className="content-app-bar-actions">
        <AppearanceControl />
        <Link className="content-back-link" href={href}>
          {label}
        </Link>
      </div>
    </header>
  );
}
