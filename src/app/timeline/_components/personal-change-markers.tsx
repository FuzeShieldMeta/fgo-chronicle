import type { PersonalChangeMarker } from "../_lib/planner-change-markers";

export function personalChangeKind(marker?: PersonalChangeMarker) {
  if (marker?.reward) return marker.summon ? "mixed" : "reward";
  return marker?.summon ? "summon" : undefined;
}

export function personalChangeDescription(marker?: PersonalChangeMarker) {
  return [
    marker?.reward ? "Saved reward override" : "",
    marker?.summon ? "Summon plan or recorded spending" : "",
  ]
    .filter(Boolean)
    .join(". ");
}

export function PersonalChangeMarkers({
  marker,
}: {
  marker?: PersonalChangeMarker;
}) {
  if (!marker?.reward && !marker?.summon) return null;
  return (
    <span
      className="timeline-personal-markers"
      role="img"
      aria-label={personalChangeDescription(marker)}
    >
      {marker.reward ? <i data-change="reward" /> : null}
      {marker.summon ? <i data-change="summon" /> : null}
    </span>
  );
}
