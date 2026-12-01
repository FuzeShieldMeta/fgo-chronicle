"use client";

import { MethodologyContent } from "~/app/methodology/_components/methodology-content";
import { TimelinePanel } from "./timeline-panel";
import { TimelinePanelHeader } from "./timeline-panel-header";

export function TimelineMethodologyDetails({
  onClose,
  onBack,
}: {
  onClose: () => void;
  onBack?: () => void;
}) {
  return (
    <TimelinePanel
      className="timeline-methodology-details"
      aria-label="How the forecast works"
    >
      <TimelinePanelHeader
        title="How the forecast works"
        headingId="timeline-methodology-heading"
        onClose={onClose}
        back={
          onBack ? { label: "Back to settings", onClick: onBack } : undefined
        }
      />
      <div className="timeline-methodology-content">
        <MethodologyContent headingLevel={3} />
      </div>
    </TimelinePanel>
  );
}
