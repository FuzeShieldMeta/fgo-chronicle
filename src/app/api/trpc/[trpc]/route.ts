import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { type NextRequest } from "next/server";

import { env } from "~/env";
import { appRouter } from "~/server/api/root";
import { createPublicTRPCContext, createTRPCContext } from "~/server/api/trpc";
import {
  buildTrpcResponseMeta,
  isPublicCacheableTrpcGet,
} from "~/server/api/trpc-http-cache";

/**
 * This wraps the `createTRPCContext` helper and provides the required context for the tRPC API when
 * handling a HTTP request (e.g. when you make requests from Client Components).
 *
 * Public-only GET queries skip `auth()` so they do not read session cookies and remain eligible
 * for Edge CDN caching.
 */
const createContext = async (req: NextRequest) => {
  if (isPublicCacheableTrpcGet(req)) {
    return createPublicTRPCContext({ headers: req.headers });
  }
  return createTRPCContext({
    headers: req.headers,
  });
};

const handler = (req: NextRequest) =>
  fetchRequestHandler({
    endpoint: "/api/trpc",
    req,
    router: appRouter,
    createContext: () => createContext(req),
    responseMeta: ({ paths, type, errors }) =>
      buildTrpcResponseMeta({
        method: req.method,
        paths,
        type,
        errors,
      }),
    onError: ({ path, error }) => {
      if (env.NODE_ENV === "development") {
        console.error(
          `❌ tRPC failed on ${path ?? "<no-path>"}: ${error.message}`,
        );
      } else if (error.code === "INTERNAL_SERVER_ERROR") {
        console.error(
          JSON.stringify({
            event: "trpc_internal_error",
            path: path ?? "<no-path>",
            code: error.code,
            errorName:
              error.cause instanceof Error ? error.cause.name : error.name,
          }),
        );
      }
    },
  });

export { handler as GET, handler as POST };
