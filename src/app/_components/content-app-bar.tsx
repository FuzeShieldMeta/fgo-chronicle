import Link from "next/link";
import { AppearanceControl } from "./appearance-control";

export function ContentAppBar({
  href = "/",
  label = "Open planner →",
}: {
  href?: string;
  label?: string;
}) {
  const leadingArrow = label.startsWith("← ");
  const trailingArrow = label.endsWith(" →");
  const cleanLabel = leadingArrow
    ? label.slice(2)
    : trailingArrow
      ? label.slice(0, -2)
      : label;
  return (
    <header className="content-app-bar">
      <Link className="content-brand" href="/" aria-label="FGO Chronicle home">
        <span className="timeline-brand-mark" aria-hidden="true" />
        <span>FGO Chronicle</span>
      </Link>
      <div className="content-app-bar-actions">
        <AppearanceControl />
        <Link className="content-back-link" href={href}>
          {leadingArrow ? <span aria-hidden="true">← </span> : null}
          {cleanLabel}
          {trailingArrow ? <span aria-hidden="true"> →</span> : null}
        </Link>
      </div>
    </header>
  );
}
