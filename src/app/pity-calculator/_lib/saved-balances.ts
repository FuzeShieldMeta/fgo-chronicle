const FORECAST_STORAGE_KEYS = [
  "fgo-chronicle:forecast-profile:v2",
  "fgo-chronicle:forecast-profile:v1",
] as const;

export type SavedSummonBalances = {
  sq: number;
  tickets: number;
  fragments: number;
};

function parseNonNegativeSafeInt(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
}

export function readSavedBalances(
  storage: Pick<Storage, "getItem">,
): SavedSummonBalances | null {
  for (const key of FORECAST_STORAGE_KEYS) {
    let raw: string | null = null;
    try {
      raw = storage.getItem(key);
    } catch {
      return null;
    }
    if (!raw) continue;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        continue;
      }
      const snapshot = (parsed as Record<string, unknown>).snapshot;
      if (
        !snapshot ||
        typeof snapshot !== "object" ||
        Array.isArray(snapshot)
      ) {
        continue;
      }
      const balances = (snapshot as Record<string, unknown>).balances;
      if (
        !balances ||
        typeof balances !== "object" ||
        Array.isArray(balances)
      ) {
        continue;
      }
      const record = balances as Record<string, unknown>;
      const sq = parseNonNegativeSafeInt(record.SAINT_QUARTZ);
      const tickets = parseNonNegativeSafeInt(record.SUMMON_TICKET);
      const fragments = parseNonNegativeSafeInt(record.SAINT_QUARTZ_FRAGMENT);
      if (sq === null && tickets === null && fragments === null) continue;
      return {
        sq: sq ?? 0,
        tickets: tickets ?? 0,
        fragments: fragments ?? 0,
      };
    } catch {
      continue;
    }
  }
  return null;
}
