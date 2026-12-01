import type { ComponentPropsWithoutRef } from "react";

export function TimelinePanel({
  className,
  children,
  empty = false,
  showHandle = !empty,
  ...props
}: ComponentPropsWithoutRef<"aside"> & {
  empty?: boolean;
  showHandle?: boolean;
}) {
  return (
    <aside
      {...props}
      className={
        className ? `timeline-details ${className}` : "timeline-details"
      }
      data-empty={empty ? "true" : "false"}
    >
      {showHandle ? (
        <div className="timeline-details-handle" aria-hidden="true" />
      ) : null}
      {children}
    </aside>
  );
}
