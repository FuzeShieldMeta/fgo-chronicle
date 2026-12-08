import { forwardRef, type ComponentPropsWithoutRef } from "react";

export const TimelinePanel = forwardRef<
  HTMLElement,
  ComponentPropsWithoutRef<"aside"> & {
    empty?: boolean;
  }
>(function TimelinePanel(
  { className, children, empty = false, ...props },
  ref,
) {
  return (
    <aside
      ref={ref}
      {...props}
      className={
        className ? `timeline-details ${className}` : "timeline-details"
      }
      data-empty={empty ? "true" : "false"}
    >
      {children}
    </aside>
  );
});
