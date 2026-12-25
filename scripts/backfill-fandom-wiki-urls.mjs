import { writeFile } from "node:fs/promises";
import path from "node:path";

import { PrismaClient } from "../generated/prisma/index.js";
import { normaliseFandomWikiUrl } from "../src/shared/fandom-wiki.mjs";
import { fandomYearTitle } from "./lib/fandom-coverage.mjs";
import { parseFandomPastEventList } from "./lib/fandom-event-list.mjs";
import {
  DEFAULT_INTER_BATCH_DELAY_MS,
  extractFandomEventPageId,
  fetchFandomPagesByIds,
  fetchPageSections,
  fetchServantCandidatePages,
  fetchVerifiedUsSubpages,
  findVerifiedSummoningSectionAnchor,
  isEventWikiPage,
  matchAtlasEventToFandomListEntry,
  servantCandidateTitles,
  verifyServantWikiCandidate,
} from "./lib/fandom-wiki-backfill.mjs";

const db = new PrismaClient();

function parseArgs(argv = process.argv.slice(2)) {
  let write = false;
  let scope = "all";
  let reportPath = null;
  for (const arg of argv) {
    if (arg === "--write") {
      write = true;
    } else if (arg === "--dry-run") {
      write = false;
    } else if (arg.startsWith("--scope=")) {
      scope = arg.slice("--scope=".length);
    } else if (arg.startsWith("--report=")) {
      reportPath = path.resolve(arg.slice("--report=".length));
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!["all", "events", "servants", "campaigns"].includes(scope)) {
    throw new Error(
      `Invalid --scope="${scope}". Expected all, events, servants, or campaigns.`,
    );
  }
  return { write, scope, reportPath };
}

function wikiTitleFromUrl(url) {
  const parsed = new URL(url);
  return decodeURIComponent(parsed.pathname.slice("/wiki/".length));
}

async function backfillEvents(write) {
  const events = await db.event.findMany({
    select: {
      id: true,
      sourceKey: true,
      name: true,
      type: true,
      status: true,
      sourceStartsAt: true,
      wikiUrl: true,
      wikiUrlReviewedAt: true,
      wikiUrlLocked: true,
      curation: { select: { active: true, name: true } },
    },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
  });

  const fandomEligible = [];
  const atlasCandidates = [];
  const skippedLockedOrReviewed = [];
  const unmatchedNonFandom = [];

  for (const event of events) {
    if (event.wikiUrlReviewedAt != null || event.wikiUrlLocked) {
      skippedLockedOrReviewed.push(event.id);
      continue;
    }
    const pageId = extractFandomEventPageId(event.sourceKey);
    if (pageId) {
      fandomEligible.push({ ...event, pageId });
      continue;
    }
    if (event.sourceKey.startsWith("atlas:JP:event:") && event.sourceStartsAt) {
      atlasCandidates.push({
        ...event,
        displayName: event.curation?.active ? event.curation.name : event.name,
      });
      continue;
    }
    unmatchedNonFandom.push({
      id: event.id,
      sourceKey: event.sourceKey,
      name: event.name,
      reason: "non-fandom-source-key",
    });
  }

  const pagesById = await fetchFandomPagesByIds(
    fandomEligible.map((item) => item.pageId),
  );

  // Match Atlas-sourced JP events against Fandom's `Event List/<year> Events` pages
  const atlasYears = [
    ...new Set(
      atlasCandidates.map((event) =>
        new Date(
          event.sourceStartsAt.getTime() + 9 * 60 * 60 * 1000,
        ).getUTCFullYear(),
      ),
    ),
  ];
  const eventListTitles = atlasYears.map(fandomYearTitle);
  const eventListPages = eventListTitles.length
    ? await fetchServantCandidatePages(eventListTitles)
    : new Map();
  const parsedListEntries = atlasYears.flatMap((year) => {
    const page = eventListPages.get(fandomYearTitle(year));
    return page?.wikitext ? parseFandomPastEventList(page.wikitext, year) : [];
  });

  const matchedAtlas = [];
  for (const event of atlasCandidates) {
    const match = matchAtlasEventToFandomListEntry(
      {
        name: event.displayName,
        type: event.type,
        sourceStartsAt: event.sourceStartsAt,
      },
      parsedListEntries,
    );
    if (match) {
      matchedAtlas.push({ ...event, matchedPageTitle: match.pageTitle });
    } else {
      unmatchedNonFandom.push({
        id: event.id,
        sourceKey: event.sourceKey,
        name: event.displayName,
        reason: "atlas-event-not-matched-in-fandom-list",
      });
    }
  }

  // Fetch full info + wikitext + categories once for matched Atlas candidates to verify
  // they are Event pages (never Servant, Enemy, Disambiguation, or standalone Summoning pages).
  const verifiedAtlasPages = matchedAtlas.length
    ? await fetchServantCandidatePages(
        matchedAtlas.map((item) => item.matchedPageTitle),
      )
    : new Map();

  const officialParents = [
    ...fandomEligible
      .filter((item) => item.status === "OFFICIAL")
      .map((item) => pagesById.get(item.pageId)?.title),
    ...matchedAtlas
      .filter((item) => item.status === "OFFICIAL")
      .map((item) => verifiedAtlasPages.get(item.matchedPageTitle)?.title),
  ].filter(Boolean);
  const usSubpages = await fetchVerifiedUsSubpages(officialParents);

  const updates = [];
  const missing = [];

  async function applyEventWikiUpdate(event, displayName, page) {
    const preferredUrl =
      event.status === "OFFICIAL" && usSubpages.has(page.title)
        ? usSubpages.get(page.title)
        : page.fullurl;
    const wikiUrl = normaliseFandomWikiUrl(preferredUrl);
    if (!wikiUrl || wikiUrl === event.wikiUrl) return;
    updates.push({ id: event.id, name: displayName, wikiUrl });
    if (write) {
      await db.event.update({
        where: { id: event.id },
        data: { wikiUrl },
      });
    }
  }

  for (const event of fandomEligible) {
    const page = pagesById.get(event.pageId);
    if (!page || page.missing || !page.fullurl) {
      missing.push({
        id: event.id,
        sourceKey: event.sourceKey,
        name: event.name,
        pageId: event.pageId,
      });
      continue;
    }
    await applyEventWikiUpdate(event, event.name, page);
  }

  for (const event of matchedAtlas) {
    const page = verifiedAtlasPages.get(event.matchedPageTitle);
    if (!page || page.missing || !page.fullurl || !isEventWikiPage(page)) {
      missing.push({
        id: event.id,
        sourceKey: event.sourceKey,
        name: event.displayName,
        pageTitle: event.matchedPageTitle,
      });
      continue;
    }
    await applyEventWikiUpdate(event, event.displayName, page);
  }

  return {
    examined: events.length,
    skippedLockedOrReviewed: skippedLockedOrReviewed.length,
    matched: updates.length,
    missing,
    unmatchedNonFandom,
    updates,
  };
}

async function backfillServants(write) {
  const servants = await db.servant.findMany({
    select: {
      id: true,
      name: true,
      className: true,
      wikiUrl: true,
      wikiUrlReviewedAt: true,
    },
    orderBy: { id: "asc" },
  });

  const eligible = [];
  let skippedReviewed = 0;
  for (const servant of servants) {
    if (servant.wikiUrlReviewedAt != null) {
      skippedReviewed += 1;
      continue;
    }
    eligible.push(servant);
  }

  const allCandidateTitles = eligible.flatMap(servantCandidateTitles);
  const candidatePages = await fetchServantCandidatePages(allCandidateTitles);

  const updates = [];
  const unmatched = [];
  for (const servant of eligible) {
    let matchedUrl = null;
    for (const title of servantCandidateTitles(servant)) {
      const page = candidatePages.get(title);
      const verified = verifyServantWikiCandidate({
        servantId: servant.id,
        page,
      });
      if (verified) {
        matchedUrl = verified;
        break;
      }
    }
    if (!matchedUrl) {
      unmatched.push({
        id: servant.id,
        name: servant.name,
        className: servant.className,
      });
      continue;
    }
    if (matchedUrl !== servant.wikiUrl) {
      updates.push({ id: servant.id, name: servant.name, wikiUrl: matchedUrl });
      if (write) {
        await db.servant.update({
          where: { id: servant.id },
          data: { wikiUrl: matchedUrl },
        });
      }
    }
  }

  return {
    examined: servants.length,
    skippedReviewed,
    matched: updates.length,
    unmatched,
    updates,
  };
}

async function backfillBannerCampaigns(write) {
  const campaigns = await db.bannerCampaign.findMany({
    select: {
      sourceKey: true,
      name: true,
      wikiUrl: true,
      wikiUrlReviewedAt: true,
      event: { select: { wikiUrl: true } },
    },
    orderBy: { sourceKey: "asc" },
  });

  let skippedReviewed = 0;
  const updates = [];
  const unmatched = [];
  const sectionCache = new Map();

  for (const campaign of campaigns) {
    if (campaign.wikiUrlReviewedAt != null) {
      skippedReviewed += 1;
      continue;
    }
    const baseEventUrl = normaliseFandomWikiUrl(campaign.event?.wikiUrl);
    if (!baseEventUrl) {
      unmatched.push({
        sourceKey: campaign.sourceKey,
        name: campaign.name,
        reason: "no-parent-event-wiki-url",
      });
      continue;
    }
    const baseWithoutHash = baseEventUrl.split("#")[0];
    const title = wikiTitleFromUrl(baseWithoutHash);
    if (!sectionCache.has(title)) {
      const sections = await fetchPageSections(title);
      sectionCache.set(title, findVerifiedSummoningSectionAnchor(sections));
      await new Promise((resolve) =>
        setTimeout(resolve, DEFAULT_INTER_BATCH_DELAY_MS),
      );
    }
    const anchor = sectionCache.get(title);
    const candidateUrl = normaliseFandomWikiUrl(
      anchor ? `${baseWithoutHash}#${anchor}` : baseWithoutHash,
    );
    if (!candidateUrl) continue;
    if (candidateUrl !== campaign.wikiUrl) {
      updates.push({
        sourceKey: campaign.sourceKey,
        name: campaign.name,
        wikiUrl: candidateUrl,
      });
      if (write) {
        await db.bannerCampaign.update({
          where: { sourceKey: campaign.sourceKey },
          data: { wikiUrl: candidateUrl },
        });
      }
    }
  }

  return {
    examined: campaigns.length,
    skippedReviewed,
    matched: updates.length,
    unmatched,
    updates,
  };
}

async function main() {
  const { write, scope, reportPath } = parseArgs();
  const mode = write ? "WRITE" : "DRY-RUN";
  const report = { mode, scope, generatedAt: new Date().toISOString() };

  if (scope === "all" || scope === "events") {
    report.events = await backfillEvents(write);
    console.log(
      `[${mode}] Events: examined=${report.events.examined}, skipped=${report.events.skippedLockedOrReviewed}, matched=${report.events.matched}, missing=${report.events.missing.length}, nonFandom=${report.events.unmatchedNonFandom.length}`,
    );
  }
  if (scope === "all" || scope === "servants") {
    report.servants = await backfillServants(write);
    console.log(
      `[${mode}] Servants: examined=${report.servants.examined}, skipped=${report.servants.skippedReviewed}, matched=${report.servants.matched}, unmatched=${report.servants.unmatched.length}`,
    );
  }
  if (scope === "all" || scope === "campaigns") {
    report.campaigns = await backfillBannerCampaigns(write);
    console.log(
      `[${mode}] BannerCampaigns: examined=${report.campaigns.examined}, skipped=${report.campaigns.skippedReviewed}, matched=${report.campaigns.matched}, unmatched=${report.campaigns.unmatched.length}`,
    );
  }

  const totalMatched =
    (report.events?.matched ?? 0) +
    (report.servants?.matched ?? 0) +
    (report.campaigns?.matched ?? 0);
  if (write && totalMatched > 0) {
    await db.curatorChange.create({
      data: {
        actorId: "system:fandom-wiki-backfill",
        targetKind: "EVENT",
        targetId: "fandom-wiki-backfill",
        action: "BACKFILL_WIKI_URLS",
        reason: `Backfilled Fandom wikiUrl values (${report.events?.matched ?? 0} events, ${report.servants?.matched ?? 0} servants, ${report.campaigns?.matched ?? 0} campaigns).`,
        before: {},
        after: {
          events: report.events?.matched ?? 0,
          servants: report.servants?.matched ?? 0,
          campaigns: report.campaigns?.matched ?? 0,
        },
      },
    });
  }

  if (reportPath) {
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    console.log(`[${mode}] Wrote review report to ${reportPath}`);
  }
}

try {
  await main();
} catch (error) {
  console.error("Fandom wiki URL backfill failed.");
  console.error(error);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
