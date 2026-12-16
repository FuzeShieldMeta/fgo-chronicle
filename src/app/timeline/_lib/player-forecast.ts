import { z } from "zod";
import { recurringIncomeRules } from "~/app/timeline/_lib/recurring-income-rules";
import { calendarDayDistance } from "~/app/timeline/_lib/schedule-layout";

export const forecastResourceTypes = [
  "SAINT_QUARTZ",
  "SUMMON_TICKET",
  "SAINT_QUARTZ_FRAGMENT",
  "HOLY_GRAIL",
  "CRYSTALLIZED_LORE",
] as const;

export type ForecastResourceType = (typeof forecastResourceTypes)[number];

export type ForecastBalances = Record<ForecastResourceType, number>;

const calendarDayPattern = /^\d{4}-\d{2}-\d{2}$/;

const forecastBalancesSchema = z.object(
  Object.fromEntries(
    forecastResourceTypes.map((type) => [type, z.number().int().nonnegative()]),
  ) as Record<ForecastResourceType, z.ZodNumber>,
);

export const playerForecastProfileSchema = z.object({
  version: z.literal(2),
  storyProgress: z
    .object({
      mainWarId: z
        .number()
        .int()
        .nonnegative()
        .nullable()
        .transform((id) => (id === 0 ? null : id)),
      optionalWarIds: z.array(z.number().int().positive()),
    })
    .optional(),
  snapshot: z.object({
    effectiveDate: z
      .string()
      .regex(calendarDayPattern)
      .refine(
        (value) => !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)),
        "Enter a valid calendar date.",
      ),
    balances: forecastBalancesSchema,
  }),
  cumulativeLoginCount: z.number().int().nonnegative(),
  consecutiveLoginDay: z.number().int().min(1).max(7).nullable(),
  includeMonthlyManaPrismTickets: z.boolean(),
  includeWeeklyMasterMissions: z.boolean(),
  autoConvertFragments: z.boolean().optional(),
  reservePulls: z.number().int().nonnegative().optional(),
  pullDisplay: z.enum(["hybrid", "total", "multis"]).optional(),
  classicStacking: z.boolean().optional(),
});

export type PlayerForecastProfile = z.infer<typeof playerForecastProfileSchema>;

export const playerForecastStorageKey = "fgo-chronicle:forecast-profile:v2";
const versionOnePlayerForecastStorageKey = "fgo-chronicle:forecast-profile:v1";

export const emptyForecastBalances: ForecastBalances = {
  SAINT_QUARTZ: 0,
  SUMMON_TICKET: 0,
  SAINT_QUARTZ_FRAGMENT: 0,
  HOLY_GRAIL: 0,
  CRYSTALLIZED_LORE: 0,
};

export const defaultTotalLoginCount = 100;

export function createDefaultPlayerForecastProfile(
  currentDay: string,
): PlayerForecastProfile {
  return {
    version: 2,
    snapshot: {
      effectiveDate: currentDay,
      balances: { ...emptyForecastBalances },
    },
    cumulativeLoginCount: defaultTotalLoginCount,
    consecutiveLoginDay: null,
    includeMonthlyManaPrismTickets: true,
    includeWeeklyMasterMissions: true,
  };
}

export function advanceLoginCountsForDate(
  profile: Pick<
    PlayerForecastProfile,
    "snapshot" | "cumulativeLoginCount" | "consecutiveLoginDay"
  >,
  targetDay: string,
): Pick<PlayerForecastProfile, "cumulativeLoginCount" | "consecutiveLoginDay"> {
  const elapsedDays = Math.max(
    0,
    calendarDayDistance(profile.snapshot.effectiveDate, targetDay),
  );
  if (elapsedDays === 0) {
    return {
      cumulativeLoginCount: profile.cumulativeLoginCount,
      consecutiveLoginDay: profile.consecutiveLoginDay,
    };
  }
  const cycleLength = recurringIncomeRules.consecutiveLogin.cycleLengthDays;
  return {
    cumulativeLoginCount: profile.cumulativeLoginCount + elapsedDays,
    consecutiveLoginDay:
      profile.consecutiveLoginDay === null
        ? null
        : ((profile.consecutiveLoginDay - 1 + elapsedDays) % cycleLength) + 1,
  };
}

export function parsePlayerForecastProfile(
  value: unknown,
): PlayerForecastProfile | null {
  const result = playerForecastProfileSchema.safeParse(value);
  return result.success ? result.data : null;
}

function migrateDraftVersionTwoPlayerForecastProfile(
  value: unknown,
): PlayerForecastProfile | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as {
    version?: unknown;
    snapshot?: unknown;
    cumulativeLoginCount?: unknown;
    consecutiveLoginDay?: unknown;
    monthlyManaPrismTickets?: unknown;
    includeWeeklyMasterMissions?: unknown;
  };
  if (candidate.version !== 2) return null;
  const ticketQuantity = z
    .number()
    .int()
    .min(0)
    .max(recurringIncomeRules.monthlyManaPrismExchange.maximumTickets)
    .safeParse(candidate.monthlyManaPrismTickets);
  if (!ticketQuantity.success) return null;

  return parsePlayerForecastProfile({
    version: 2,
    snapshot: candidate.snapshot,
    cumulativeLoginCount: candidate.cumulativeLoginCount,
    consecutiveLoginDay: candidate.consecutiveLoginDay,
    includeMonthlyManaPrismTickets: ticketQuantity.data > 0,
    includeWeeklyMasterMissions: candidate.includeWeeklyMasterMissions,
  });
}

function migrateVersionOnePlayerForecastProfile(
  value: unknown,
): PlayerForecastProfile | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as {
    version?: unknown;
    snapshot?: unknown;
    cumulativeLoginCount?: unknown;
  };
  if (candidate.version !== 1) return null;

  const defaultProfile = createDefaultPlayerForecastProfile(
    new Date().toISOString().slice(0, 10),
  );
  return parsePlayerForecastProfile({
    ...defaultProfile,
    snapshot: candidate.snapshot,
    cumulativeLoginCount:
      candidate.cumulativeLoginCount === null
        ? defaultProfile.cumulativeLoginCount
        : candidate.cumulativeLoginCount,
  });
}

function salvagePlayerForecastProfile(
  value: unknown,
): PlayerForecastProfile | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  if (candidate.version !== 2) return null;
  if (
    "monthlyManaPrismTickets" in candidate &&
    typeof candidate.includeMonthlyManaPrismTickets !== "boolean"
  ) {
    return null;
  }

  const rawSnapshot = candidate.snapshot;
  if (
    !rawSnapshot ||
    typeof rawSnapshot !== "object" ||
    Array.isArray(rawSnapshot)
  ) {
    return null;
  }
  const snapshotRecord = rawSnapshot as Record<string, unknown>;
  const effectiveDateResult =
    playerForecastProfileSchema.shape.snapshot.shape.effectiveDate.safeParse(
      snapshotRecord.effectiveDate,
    );
  if (!effectiveDateResult.success) return null;

  const rawBalances = snapshotRecord.balances;
  if (
    !rawBalances ||
    typeof rawBalances !== "object" ||
    Array.isArray(rawBalances)
  ) {
    return null;
  }
  const balancesRecord = rawBalances as Record<string, unknown>;
  const balances: ForecastBalances = { ...emptyForecastBalances };
  let validBalanceCount = 0;
  for (const type of forecastResourceTypes) {
    const parsedBalance = forecastBalancesSchema.shape[type].safeParse(
      balancesRecord[type],
    );
    if (parsedBalance.success) {
      balances[type] = parsedBalance.data;
      validBalanceCount += 1;
    }
  }
  if (validBalanceCount === 0) return null;

  const cumulativeLoginResult =
    playerForecastProfileSchema.shape.cumulativeLoginCount.safeParse(
      candidate.cumulativeLoginCount,
    );
  const consecutiveLoginResult =
    playerForecastProfileSchema.shape.consecutiveLoginDay.safeParse(
      candidate.consecutiveLoginDay,
    );

  const salvaged: Record<string, unknown> = {
    version: 2,
    snapshot: {
      effectiveDate: effectiveDateResult.data,
      balances,
    },
    cumulativeLoginCount: cumulativeLoginResult.success
      ? cumulativeLoginResult.data
      : defaultTotalLoginCount,
    consecutiveLoginDay: consecutiveLoginResult.success
      ? consecutiveLoginResult.data
      : null,
    includeMonthlyManaPrismTickets:
      typeof candidate.includeMonthlyManaPrismTickets === "boolean"
        ? candidate.includeMonthlyManaPrismTickets
        : true,
    includeWeeklyMasterMissions:
      typeof candidate.includeWeeklyMasterMissions === "boolean"
        ? candidate.includeWeeklyMasterMissions
        : true,
  };

  const storyProgressResult =
    playerForecastProfileSchema.shape.storyProgress.safeParse(
      candidate.storyProgress,
    );
  if (storyProgressResult.success && storyProgressResult.data !== undefined) {
    salvaged.storyProgress = storyProgressResult.data;
  }
  if (typeof candidate.autoConvertFragments === "boolean") {
    salvaged.autoConvertFragments = candidate.autoConvertFragments;
  }
  const reservePullsResult =
    playerForecastProfileSchema.shape.reservePulls.safeParse(
      candidate.reservePulls,
    );
  if (reservePullsResult.success && reservePullsResult.data !== undefined) {
    salvaged.reservePulls = reservePullsResult.data;
  }
  const pullDisplayResult =
    playerForecastProfileSchema.shape.pullDisplay.safeParse(
      candidate.pullDisplay,
    );
  if (pullDisplayResult.success && pullDisplayResult.data !== undefined) {
    salvaged.pullDisplay = pullDisplayResult.data;
  }
  if (typeof candidate.classicStacking === "boolean") {
    salvaged.classicStacking = candidate.classicStacking;
  }

  return parsePlayerForecastProfile(salvaged);
}

export function loadPlayerForecastProfile(storage: Storage) {
  try {
    const value = storage.getItem(playerForecastStorageKey);
    if (value) {
      const parsedValue: unknown = JSON.parse(value);
      return (
        parsePlayerForecastProfile(parsedValue) ??
        migrateDraftVersionTwoPlayerForecastProfile(parsedValue) ??
        salvagePlayerForecastProfile(parsedValue)
      );
    }

    const versionOneValue = storage.getItem(versionOnePlayerForecastStorageKey);
    return versionOneValue
      ? migrateVersionOnePlayerForecastProfile(JSON.parse(versionOneValue))
      : null;
  } catch {
    return null;
  }
}

export function savePlayerForecastProfile(
  storage: Storage,
  profile: PlayerForecastProfile,
) {
  storage.setItem(playerForecastStorageKey, JSON.stringify(profile));
}

export function clearPlayerForecastProfile(storage: Storage) {
  storage.removeItem(playerForecastStorageKey);
  storage.removeItem(versionOnePlayerForecastStorageKey);
}
