import { scheduleConfidenceItems } from "~/app/timeline/_lib/schedule-date";

export function ScheduleConfidenceKey({
  className,
}: {
  className?: string;
} = {}) {
  return (
    <ul
      className={
        className
          ? `timeline-confidence-key ${className}`
          : "timeline-confidence-key"
      }
      aria-label="Schedule confidence key"
    >
      {scheduleConfidenceItems.map((item) => (
        <li key={item.status} data-status={item.status}>
          <i aria-hidden="true" />
          <span>
            <strong>{item.label}:</strong> {item.description}
          </span>
        </li>
      ))}
    </ul>
  );
}
