import { z } from "zod";
import { standardSoloSsrRate } from "./summon-rate";

const safeCount = z.number().int().nonnegative().safe();
export const quartzPerSingle = 3;
export const fragmentsPerQuartz = 7;
export const paidSummonsPerMulti = 10;
export const quartzPerMulti = quartzPerSingle * paidSummonsPerMulti;
export const summonPityThreshold = 330;

export function forecastPullBudget(
  quartz: number,
  tickets: number,
  fragments: number,
) {
  const convertedQuartz = Math.floor(fragments / fragmentsPerQuartz);
  const base = Math.max(
    0,
    Math.floor((quartz + convertedQuartz) / quartzPerSingle) + tickets,
  );
  const multis = Math.floor(base / paidSummonsPerMulti);
  return {
    total: base + multis,
    multis,
    singles: base % paidSummonsPerMulti,
  };
}

export function calculateRemainingPulls({
  availablePulls,
  plannedPulls,
  after,
  autoConvertFragments = true,
}: {
  availablePulls: number;
  plannedPulls: number;
  after: {
    quartz: number;
    tickets: number;
    fragments: number;
  };
  autoConvertFragments?: boolean;
}): number {
  const netRemaining = availablePulls - plannedPulls;
  const hasCurrencyDeficit =
    after.quartz < 0 || after.tickets < 0 || after.fragments < 0;
  if (hasCurrencyDeficit || plannedPulls > availablePulls) {
    return netRemaining;
  }
  const fromAfter = forecastPullBudget(
    after.quartz,
    after.tickets,
    autoConvertFragments ? after.fragments : 0,
  ).total;
  return Math.min(fromAfter, netRemaining);
}

export function remainingQuartzForTargetPulls({
  quartz,
  tickets,
  fragments = 0,
  targetPulls = summonPityThreshold,
}: {
  quartz: number;
  tickets: number;
  fragments?: number;
  targetPulls?: number;
}): number {
  const target = Math.max(0, Math.floor(targetPulls));
  if (target === 0) return 0;
  const requiredBase = Math.ceil(
    (paidSummonsPerMulti * target) / (paidSummonsPerMulti + 1),
  );
  const requiredQuartzSingles = Math.max(
    0,
    requiredBase - Math.max(0, Math.floor(tickets)),
  );
  const requiredTotalQuartz = requiredQuartzSingles * quartzPerSingle;
  const convertedQuartz = Math.floor(
    Math.max(0, fragments) / fragmentsPerQuartz,
  );
  const totalQuartz = Math.max(0, Math.floor(quartz)) + convertedQuartz;
  return Math.max(0, requiredTotalQuartz - totalQuartz);
}

function formatCountedNoun(
  count: number,
  singular: string,
  plural: string,
): string {
  return `${count.toLocaleString("en-NZ")} ${count === 1 ? singular : plural}`;
}

export function formatSummonRollBreakdown({
  multis,
  quartzSingles,
  tickets,
  singleBonuses = 0,
  fragmentsConverted = 0,
}: {
  multis: number;
  quartzSingles: number;
  tickets: number;
  singleBonuses?: number;
  fragmentsConverted?: number;
}): string {
  const parts: string[] = [];
  if (multis > 0) parts.push(formatCountedNoun(multis, "multi", "multis"));
  if (quartzSingles > 0) {
    parts.push(formatCountedNoun(quartzSingles, "SQ single", "SQ singles"));
  }
  if (tickets > 0) parts.push(formatCountedNoun(tickets, "ticket", "tickets"));
  if (fragmentsConverted > 0) {
    parts.push(formatCountedNoun(fragmentsConverted, "fragment", "fragments"));
  }
  if (singleBonuses > 0) {
    parts.push(`+${singleBonuses.toLocaleString("en-NZ")} bonus`);
  }
  return parts.length > 0 ? parts.join(" · ") : "0 summons";
}

export function formatMultiSingleBreakdown(
  multis: number,
  singles: number,
): string {
  const parts: string[] = [];
  if (multis > 0) parts.push(formatCountedNoun(multis, "multi", "multis"));
  if (singles > 0) parts.push(formatCountedNoun(singles, "single", "singles"));
  return parts.length > 0 ? parts.join(", ") : "0 pulls";
}

export function formatSessionSpendSummary(
  spending: {
    multis: number;
    quartzSingles: number;
    tickets: number;
    fragmentsConverted: number;
  },
  startingBonusCount = 0,
): string {
  let totalPulls = 0;
  let singleBonuses = 0;
  try {
    const cost = calculateSummonCost({
      ...spending,
      startingBonusCount,
    });
    totalPulls = cost.totalResults;
    singleBonuses = Math.max(0, cost.bonusSummons - spending.multis);
  } catch {
    totalPulls =
      spending.multis * (paidSummonsPerMulti + 1) +
      spending.quartzSingles +
      spending.tickets;
  }
  const components: string[] = [];
  if (spending.multis > 0) {
    components.push(formatCountedNoun(spending.multis, "multi", "multis"));
  }
  if (spending.quartzSingles > 0) {
    components.push(
      formatCountedNoun(spending.quartzSingles, "SQ single", "SQ singles"),
    );
  }
  if (spending.fragmentsConverted > 0) {
    components.push(
      formatCountedNoun(spending.fragmentsConverted, "fragment", "fragments"),
    );
  }
  if (spending.tickets > 0) {
    components.push(formatCountedNoun(spending.tickets, "ticket", "tickets"));
  }
  const pullLabel = formatCountedNoun(totalPulls, "pull", "pulls");
  const bonusSuffix =
    singleBonuses > 0
      ? ` (+${singleBonuses.toLocaleString("en-NZ")} bonus)`
      : "";
  return components.length > 0
    ? `${pullLabel} · ${components.join(", ")}${bonusSuffix}`
    : pullLabel;
}

export function pullsForTargetProbability({
  probability,
  rate = standardSoloSsrRate,
  guaranteedAt = summonPityThreshold,
}: {
  probability: number;
  rate?: number;
  guaranteedAt?: number | null;
}): number {
  if (probability <= 0 || rate <= 0) return 0;
  if (rate >= 1) return 1;
  const clamped = Math.min(0.999, Math.max(0.0001, probability));
  const raw = Math.ceil(Math.log(1 - clamped) / Math.log1p(-rate));
  if (guaranteedAt !== null) {
    return Math.min(Math.max(0, guaranteedAt), Math.max(1, raw));
  }
  return Math.max(1, raw);
}

export function standardSsrOdds(
  pulls: number,
  rate = standardSoloSsrRate,
  guaranteedAt = summonPityThreshold,
) {
  if (pulls <= 0) return 0;
  return pulls >= guaranteedAt ? 1 : -Math.expm1(pulls * Math.log1p(-rate));
}

export const summonSpendInputSchema = z.object({
  multis: safeCount,
  quartzSingles: safeCount,
  tickets: safeCount,
  fragmentsConverted: safeCount.refine(
    (value) => value % fragmentsPerQuartz === 0,
    "Convert Saint Quartz Fragments in groups of seven.",
  ),
  startingBonusCount: z.number().int().min(0).max(9),
});

export type SummonSpendInput = z.infer<typeof summonSpendInputSchema>;

export type SummonCost = {
  quartzSpent: number;
  ticketsSpent: number;
  fragmentsConverted: number;
  quartzFromFragments: number;
  paidSummons: number;
  bonusSummons: number;
  totalResults: number;
  endingBonusCount: number;
};

export function automaticFragmentConversion({
  quartzCost,
  quartzAvailable,
  fragmentsAvailable,
}: {
  quartzCost: number;
  quartzAvailable: number;
  fragmentsAvailable: number;
}) {
  const cost = safeCount.parse(quartzCost);
  const availableQuartz = z.number().int().safe().parse(quartzAvailable);
  const availableFragments = Math.max(
    0,
    z.number().int().safe().parse(fragmentsAvailable),
  );
  const missingQuartz = Math.max(0, cost - availableQuartz);
  const quartzFromFragments = Math.min(
    missingQuartz,
    Math.floor(availableFragments / fragmentsPerQuartz),
  );
  return safeResult(
    quartzFromFragments * fragmentsPerQuartz,
    "Fragment conversion",
  );
}

export function parseSummonSpendInput(value: unknown): SummonSpendInput | null {
  const result = summonSpendInputSchema.safeParse(value);
  return result.success ? result.data : null;
}

function safeResult(value: number, label: string) {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} exceeds the supported range.`);
  }
  return value;
}

export function calculateAvailablePulls({
  quartz,
  fragments = 0,
  tickets = 0,
  startingBonusCount,
}: {
  quartz: number;
  fragments?: number;
  tickets?: number;
  startingBonusCount: number;
}) {
  const quartzFromFragments = Math.floor(
    Math.max(0, fragments) / fragmentsPerQuartz,
  );
  const availableQuartz = Math.max(0, quartz + quartzFromFragments);
  const multis = Math.floor(availableQuartz / quartzPerMulti);
  const quartzSingles = Math.floor(
    (availableQuartz % quartzPerMulti) / quartzPerSingle,
  );
  const availableTickets = Math.max(0, tickets);
  const cost = calculateSummonCost({
    multis,
    quartzSingles,
    tickets: availableTickets,
    fragmentsConverted: 0,
    startingBonusCount,
  });
  return {
    multis,
    singles: quartzSingles + availableTickets,
    total: cost.totalResults,
  };
}

function singlesForResults(targetResults: number, bonusCount: number) {
  if (targetResults <= 0) return 0;
  return Math.max(
    0,
    Math.ceil(
      (paidSummonsPerMulti * targetResults - bonusCount) /
        (paidSummonsPerMulti + 1),
    ),
  );
}

export function allocatePresetPulls({
  targetPulls,
  availableTickets,
  startingBonusCount = 0,
}: {
  targetPulls: number;
  availableTickets: number;
  startingBonusCount?: number;
}): {
  multis: number;
  quartzSingles: number;
  tickets: number;
} {
  const target = Math.max(0, Math.floor(targetPulls));
  if (target === 0) {
    return { multis: 0, quartzSingles: 0, tickets: 0 };
  }

  const ticketsPool = Math.max(0, Math.floor(availableTickets));
  const bonus = Math.min(
    paidSummonsPerMulti - 1,
    Math.max(0, Math.floor(startingBonusCount)),
  );

  const ticketsNeeded = singlesForResults(target, bonus);
  const tickets = Math.min(ticketsPool, ticketsNeeded);
  const ticketResults =
    tickets + Math.floor((bonus + tickets) / paidSummonsPerMulti);
  const bonusAfterTickets = (bonus + tickets) % paidSummonsPerMulti;
  const remainingPulls = Math.max(0, target - ticketResults);

  if (remainingPulls === 0) {
    return { multis: 0, quartzSingles: 0, tickets };
  }

  const resultsPerMulti = paidSummonsPerMulti + 1;
  const fullMultis = Math.floor(remainingPulls / resultsPerMulti);
  const remainder = remainingPulls % resultsPerMulti;
  const singlesNeeded = singlesForResults(remainder, bonusAfterTickets);

  if (singlesNeeded >= paidSummonsPerMulti) {
    return { multis: fullMultis + 1, quartzSingles: 0, tickets };
  }

  return { multis: fullMultis, quartzSingles: singlesNeeded, tickets };
}

export function calculateSummonCost(value: SummonSpendInput): SummonCost {
  const input = summonSpendInputSchema.parse(value);
  const singleSummons = safeResult(
    input.quartzSingles + input.tickets,
    "Single summon count",
  );
  const bonusProgress = safeResult(
    input.startingBonusCount + singleSummons,
    "Bonus summon progress",
  );
  const multiPaidSummons = safeResult(
    input.multis * paidSummonsPerMulti,
    "Multi summon count",
  );
  const paidSummons = safeResult(
    multiPaidSummons + singleSummons,
    "Paid summon count",
  );
  const bonusSummons = safeResult(
    input.multis + Math.floor(bonusProgress / paidSummonsPerMulti),
    "Bonus summon count",
  );

  return {
    quartzSpent: safeResult(
      input.multis * quartzPerMulti + input.quartzSingles * quartzPerSingle,
      "Saint Quartz cost",
    ),
    ticketsSpent: input.tickets,
    fragmentsConverted: input.fragmentsConverted,
    quartzFromFragments: input.fragmentsConverted / fragmentsPerQuartz,
    paidSummons,
    bonusSummons,
    totalResults: safeResult(paidSummons + bonusSummons, "Summon result count"),
    endingBonusCount: bonusProgress % paidSummonsPerMulti,
  };
}
