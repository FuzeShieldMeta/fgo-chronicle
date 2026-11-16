import { readBoundedFile } from "./lib/file-input.mjs";
import { writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { PrismaClient } from "../generated/prisma";
import {
  GLOBAL_BANNER_PUBLICATION_LIMITS as LIMITS,
  GLOBAL_ANNOUNCEMENT_LIMITS,
} from "../src/shared/global-reconciliation-config";
import { globalBannerReviewSchema } from "../src/server/services/global-banner-publication";
import { jpBannerCampaignReviewSchema } from "../src/server/services/jp-banner-roster";
import {
  inventoryJpBannerAnnouncements,
  JP_BANNER_INVENTORY_LIMITS,
} from "../src/server/services/jp-banner-inventory";
import { JP_BANNER_SERVANT_SOURCE } from "../src/server/services/jp-banner-servants";
import { parsePublisherAnnouncement } from "../src/server/services/global-announcement-parser";
import {
  downloadAtlasServantCatalogues,
  atlasJpServantCatalogueUrl,
  atlasNaServantCatalogueUrl,
} from "./lib/atlas-servant-catalogue.mjs";
import {
  previewBannerCampaignSource,
  publishBannerCampaignSource,
  type BannerCampaignSource,
} from "../src/server/services/banner-campaign-import";

const usage = [
  "Usage: npm run data:review-banner-campaign -- <preview|apply> --review=FILE [--output=NEW_FILE] [--actor-id=ID --confirm]",
  "",
  "Read saved JP or NA announcements and servant catalogues.",
  "preview: Show changes. Use --output to save the preview and acceptance form.",
  "apply: Save changes after review. Requires the preview fingerprint, a reason, --actor-id and --confirm.",
  "",
  "This command does not download files or run database migrations.",
].join("\n");
const file = z.string().min(1);
const acceptance = z
  .object({
    expectedFingerprint: z.string().regex(/^[a-f0-9]{64}$/u),
    reason: z.string(),
  })
  .strict();
const common = {
  jpCatalogue: file,
  acceptance: acceptance.optional(),
  preview: z.unknown().optional(),
};
const schema = z.discriminatedUnion("region", [
  z
    .object({
      ...common,
      region: z.literal("JP"),
      review: jpBannerCampaignReviewSchema,
      sources: z
        .array(z.object({ url: z.url(), file }).strict())
        .min(1)
        .max(LIMITS.maxBindings),
    })
    .strict(),
  z
    .object({
      ...common,
      region: z.literal("NA"),
      review: globalBannerReviewSchema,
      sourceHtml: file,
      naCatalogue: file,
    })
    .strict(),
]);
const decode = (bytes: Uint8Array) =>
  new TextDecoder("utf-8", { fatal: true }).decode(bytes);
if (process.argv.length === 3 && process.argv[2] === "--help") {
  console.log(usage);
  process.exit(0);
}
let database: PrismaClient | undefined;
try {
  const [mode, ...args] = process.argv.slice(2);
  if (mode !== "preview" && mode !== "apply") throw Error("USAGE");
  const options = new Map<string, string>();
  let confirm = false;
  for (const arg of args) {
    if (arg === "--confirm" && !confirm) {
      confirm = true;
      continue;
    }
    const match = /^--(review|output|actor-id)=(.+)$/u.exec(arg);
    if (!match || options.has(match[1]!)) throw Error("USAGE");
    options.set(match[1]!, match[2]!);
  }
  if (
    !options.get("review") ||
    (mode === "preview" && (confirm || options.has("actor-id"))) ||
    (mode === "apply" &&
      (!confirm || !options.get("actor-id") || options.has("output")))
  )
    throw Error("USAGE");
  const path = resolve(options.get("review")!),
    root = dirname(path);
  const input = schema.parse(
    JSON.parse(
      decode(await readBoundedFile(path, LIMITS.maxReviewBytes)),
    ) as unknown,
  );
  const read = async (path: string, max: number) =>
    decode(await readBoundedFile(resolve(root, path), max));
  let source: BannerCampaignSource;
  if (input.region === "JP") {
    const byUrl = new Map(input.sources.map((row) => [row.url, row.file]));
    const urls = [...new Set(input.review.pickups.map((row) => row.sourceUrl))];
    if (
      byUrl.size !== input.sources.length ||
      byUrl.size !== urls.length ||
      urls.some((url) => !byUrl.has(url))
    )
      throw Error(
        "Provide one saved HTML file for each JP announcement in the review.",
      );
    const catalogue = await read(input.jpCatalogue, LIMITS.maxCatalogueBytes);
    const fetchFn: typeof fetch = async (target) => {
      const url = target instanceof Request ? target.url : target.toString();
      if (url === JP_BANNER_SERVANT_SOURCE)
        return new Response(catalogue, {
          headers: { "content-type": "application/json" },
        });
      const local = byUrl.get(url);
      if (!local) throw Error("No saved file was provided for this source.");
      return new Response(
        await read(local, JP_BANNER_INVENTORY_LIMITS.maxBodyBytes),
        { headers: { "content-type": "text/html" } },
      );
    };
    const reports = [];
    for (
      let offset = 0;
      offset < urls.length;
      offset += JP_BANNER_INVENTORY_LIMITS.maxArticleInspections
    )
      reports.push(
        await inventoryJpBannerAnnouncements(
          {
            articleUrls: urls.slice(
              offset,
              offset + JP_BANNER_INVENTORY_LIMITS.maxArticleInspections,
            ),
            resolveServants: true,
          },
          { fetchFn },
        ),
      );
    if (
      reports.some(
        (report) =>
          report.status !== "succeeded" ||
          report.articleFailures.length ||
          report.servantCatalogue.status !== "SUCCEEDED",
      )
    )
      throw Error(
        "Some saved JP sources could not be read. Check the HTML and catalogue files.",
      );
    source = {
      region: "JP",
      review: input.review,
      report: {
        ...reports[0]!,
        articles: reports.flatMap((report) => report.articles),
      },
    };
  } else {
    const article = parsePublisherAnnouncement(
      await read(input.sourceHtml, GLOBAL_ANNOUNCEMENT_LIMITS.maxBodyBytes),
      input.review.sourceUrl,
      new Date(),
    );
    const paths = new Map([
      [atlasJpServantCatalogueUrl, input.jpCatalogue],
      [atlasNaServantCatalogueUrl, input.naCatalogue],
    ]);
    const catalogue = await downloadAtlasServantCatalogues(async (target) => {
      const url = target instanceof Request ? target.url : target.toString(),
        local = paths.get(url);
      if (!local) throw Error("No saved file was provided for this source.");
      return new Response(await read(local, LIMITS.maxCatalogueBytes), {
        headers: { "content-type": "application/json" },
      });
    });
    source = { region: "NA", article, catalogue, review: input.review };
  }
  database = new PrismaClient({ log: [] });
  if (mode === "apply") {
    if (!input.acceptance) throw Error("USAGE");
    console.log(
      JSON.stringify(
        await publishBannerCampaignSource(
          database,
          options.get("actor-id")!,
          source,
          input.acceptance,
        ),
        null,
        2,
      ),
    );
  } else {
    const preview = await previewBannerCampaignSource(database, source);
    const result = {
      ...input,
      acceptance: { expectedFingerprint: preview.fingerprint, reason: "" },
      preview,
    };
    const body = JSON.stringify(result, null, 2) + "\n",
      output = options.get("output");
    if (output)
      await writeFile(resolve(output), body, { flag: "wx", mode: 0o600 });
    else console.log(body);
  }
} catch (error) {
  if (error instanceof Error && error.message === "USAGE") console.error(usage);
  else if (error instanceof z.ZodError)
    console.error(
      `Invalid review fields: ${[...new Set(error.issues.map((issue) => issue.path.join(".") || "(root)"))].join(", ")}`,
    );
  else if (error instanceof TRPCError) console.error(error.message);
  else
    console.error(
      "Campaign review failed. Check the saved sources and database configuration.",
    );
  process.exitCode = 1;
} finally {
  await database?.$disconnect();
}
