import Image from "next/image";
import {
  incomeResourceIcons,
  incomeResourceLabels,
  incomeResourceShortLabels,
} from "../_lib/income-ledger";
import type { ForecastResourceType } from "../_lib/player-forecast";
import { timelineLayout } from "../_lib/timeline-layout-config";

export function ResourceIcon({
  resource,
  size = timelineLayout.compactResourceIconSize,
}: {
  resource: ForecastResourceType;
  size?: number;
}) {
  return (
    <Image
      src={incomeResourceIcons[resource]}
      alt=""
      width={size}
      height={size}
    />
  );
}

export function ResourceLabel({
  resource,
  compact = false,
}: {
  resource: ForecastResourceType;
  compact?: boolean;
}) {
  return (
    <span className="timeline-resource-label" data-resource={resource}>
      <ResourceIcon
        resource={resource}
        size={timelineLayout.incomeResourceIconSize}
      />
      <span>
        {(compact ? incomeResourceShortLabels : incomeResourceLabels)[resource]}
      </span>
    </span>
  );
}
