import type { RouterOutputs } from "~/trpc/react";

export type TimelineEntry = RouterOutputs["timeline"]["list"][number];
export type TimelineIncomeContribution =
  RouterOutputs["timeline"]["income"][number];
