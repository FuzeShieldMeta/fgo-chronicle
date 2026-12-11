import { env } from "~/env";
import { PrismaClient } from "../../generated/prisma";

const MIN_CONNECTION_LIMIT = 5;
const MIN_POOL_TIMEOUT = 20;

export function resolvePrismaDatasourceUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);

    const rawLimit = parsed.searchParams.get("connection_limit");
    if (rawLimit !== null) {
      const limit = Number(rawLimit);
      if (Number.isFinite(limit) && limit < MIN_CONNECTION_LIMIT) {
        parsed.searchParams.set(
          "connection_limit",
          String(MIN_CONNECTION_LIMIT),
        );
      }
    }

    const rawTimeout = parsed.searchParams.get("pool_timeout");
    const timeout = rawTimeout === null ? Number.NaN : Number(rawTimeout);
    if (!Number.isFinite(timeout) || timeout < MIN_POOL_TIMEOUT) {
      parsed.searchParams.set("pool_timeout", String(MIN_POOL_TIMEOUT));
    }

    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

const createPrismaClient = () => {
  const datasourceUrl = env.DATABASE_URL
    ? resolvePrismaDatasourceUrl(env.DATABASE_URL)
    : undefined;

  return new PrismaClient({
    ...(datasourceUrl ? { datasourceUrl } : {}),
    log:
      env.NODE_ENV === "development" ? ["query", "error", "warn"] : ["error"],
  });
};

const globalForPrisma = globalThis as unknown as {
  prisma: ReturnType<typeof createPrismaClient> | undefined;
};

export const db = globalForPrisma.prisma ?? createPrismaClient();

globalForPrisma.prisma = db;
