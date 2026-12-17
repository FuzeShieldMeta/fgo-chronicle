"use client";

import { useState } from "react";

export function DecimalRangeInput({
  value,
  min,
  max,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <input
      type="text"
      inputMode="decimal"
      value={draft ?? String(value)}
      onChange={(event) => {
        const raw = event.target.value;
        if (raw !== "" && !/^\d*\.?\d*$/.test(raw)) return;
        setDraft(raw);
        const parsed = Number(raw);
        if (
          raw.trim() !== "" &&
          Number.isFinite(parsed) &&
          parsed >= min &&
          parsed <= max
        ) {
          onChange(parsed);
        }
      }}
      onBlur={() => {
        if (draft !== null) {
          const parsed = Number(draft);
          if (draft.trim() !== "" && Number.isFinite(parsed)) {
            onChange(Math.min(max, Math.max(min, parsed)));
          }
          setDraft(null);
        }
      }}
    />
  );
}
