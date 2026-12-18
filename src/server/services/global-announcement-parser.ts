import { parse } from "parse5";

import {
  GLOBAL_ANNOUNCEMENT_LIMITS as LIMITS,
  GLOBAL_SUMMON_SECTION_LIMITS,
  SERVANT_RARITY_BY_LABEL,
} from "~/shared/global-reconciliation-config";
import { sha256Json, sha256Text } from "./evidence-hash";
import {
  hasHtmlClass as hasClass,
  htmlAttribute as attribute,
  SKIPPED_HTML_ELEMENTS as SKIPPED,
  walkHtmlNodes,
  type HtmlNode as Node,
} from "./html-dom";
import { normalizeServantName } from "./servant-name-lookup";

export const PUBLISHER_ORIGIN = "https://webview.fate-go.us";
const BLOCKS = new Set([
  "p",
  "div",
  "section",
  "article",
  "h1",
  "h2",
  "h3",
  "h4",
  "li",
  "tr",
  "table",
  "blockquote",
  "br",
]);
const ZONE_OFFSETS: Readonly<Record<string, number>> = {
  PST: -8,
  PDT: -7,
  UTC: 0,
  GMT: 0,
};
const MINUTES_PER_HOUR = 60;
const MILLISECONDS_PER_MINUTE = 60_000;
const FRIEND_POINT_PERIOD_ISSUE = "UNSUPPORTED_FRIEND_POINT_SUMMON_PERIOD";
const ZONE =
  "[A-Z]{2,5}(?:\\s*[+-]\\d{1,2}(?::\\d{2})?)?(?:\\s*\\(GMT\\s*[+-]\\s*\\d{1,2}(?::\\d{2})?\\))?(?![A-Za-z0-9:+-]|\\s*\\(GMT)";
const START_BOUNDARY = `(?<start>\\d{4}-\\d{2}-\\d{2})(?:[ \\t]+(?<startTime>\\d{2}:\\d{2}))?(?:[ \\t]+(?<startZone>${ZONE}))?`;
const END_BOUNDARY = `(?<end>(?:\\d{4}-)?\\d{2}-\\d{2})(?:[ \\t]+(?<endTime>\\d{2}:\\d{2}))?(?:[ \\t]+(?<endZone>${ZONE}))?`;
const RANGE_SEPARATOR = "[ \\t]+[-‐–—~〜]";
const RANGE = new RegExp(
  `${START_BOUNDARY}${RANGE_SEPARATOR}[ \\t]+${END_BOUNDARY}`,
  "g",
);
const COMPACT_RANGE = new RegExp(
  `${START_BOUNDARY}${RANGE_SEPARATOR}${END_BOUNDARY}`,
  "g",
);
const RELEASE = new RegExp(
  `(?<start>\\d{4}-\\d{2}-\\d{2})[ \\t]+(?<startTime>\\d{2}:\\d{2})(?:[ \\t]+(?<startZone>${ZONE}))?`,
);

function rangeBoundaries(groups: Record<string, string>) {
  const startTimezone = groups.startZone ?? groups.endZone;
  const endTimezone = groups.endZone ?? groups.startZone;
  const endDate =
    groups.end!.length === 5
      ? `${groups.start!.slice(0, 4)}-${groups.end}`
      : groups.end!;
  const start = boundary(groups.start!, groups.startTime, startTimezone);
  const end = boundary(endDate, groups.endTime, endTimezone);
  const issues = [
    ...new Set(
      [start.issue, end.issue].filter((issue): issue is string => !!issue),
    ),
  ];
  if (start.value && end.value && end.value < start.value)
    issues.push("INVALID_DATE_RANGE");
  return {
    startsAt: start.value,
    endsAt: end.value,
    startTimezone: startTimezone ?? null,
    endTimezone: endTimezone ?? null,
    issues,
  };
}

export type AnnouncementPeriodKind =
  | "EVENT"
  | "SUMMON"
  | "SHOP"
  | "MAINTENANCE"
  | "QUEST"
  | "LOGIN_BONUS"
  | "CAMPAIGN"
  | "OTHER";

export interface AnnouncementPeriod {
  sourceRecordId: string;
  kind: AnnouncementPeriodKind;
  context: string;
  rawPeriod: string;
  startsAt: string | null;
  endsAt: string | null;
  startTimezone: string | null;
  endTimezone: string | null;
  issues: string[];
  publicationAllowed: false;
  articleNameAllowed?: boolean;
  subjectName?: string;
}

export function publisherArticleUrl(value: string) {
  const url = new URL(value, PUBLISHER_ORIGIN);
  if (
    url.origin !== PUBLISHER_ORIGIN ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    value.includes("?") ||
    value.includes("#") ||
    url.pathname.length > LIMITS.maxArticlePathCharacters ||
    !/^\/\d{4}\/[a-zA-Z0-9_-]+\/?$/.test(url.pathname)
  )
    throw new Error(
      "The announcement URL is not a supported publisher article.",
    );
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  if (url.pathname.length > LIMITS.maxArticlePathCharacters)
    throw new Error(
      "The announcement URL is not a supported publisher article.",
    );
  return url.href;
}

export function isGlobalUtilityArticleUrl(sourceUrl: string) {
  try {
    const { pathname } = new URL(publisherArticleUrl(sourceUrl));
    return (
      pathname === "/2022/0522_servant_coin/" ||
      /^\/\d{4}\/[a-z0-9_-]*maintenance(?:_\d+)?\/$/iu.test(pathname)
    );
  } catch {
    return false;
  }
}

export function publisherIndexUrl(value: string) {
  const url = new URL(value, PUBLISHER_ORIGIN);
  if (
    url.origin !== PUBLISHER_ORIGIN ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    value.includes("?") ||
    value.includes("#") ||
    url.pathname.length > LIMITS.maxArticlePathCharacters ||
    !/^\/(?:maintenance\/)?(?:page\/[1-9]\d*\/)?$/.test(url.pathname)
  )
    throw new Error("The URL is not a supported publisher index.");
  return url.href;
}

export function discoverPublisherArticles(body: string, sourceUrl: string) {
  publisherIndexUrl(sourceUrl);
  if (Buffer.byteLength(body, "utf8") > LIMITS.maxBodyBytes)
    throw new Error("The announcement index exceeds the parser limit.");
  const nodes = walk(parse(body));
  const lists = nodes.filter((node) => hasClass(node, "list"));
  if (!lists.length)
    throw new Error("The publisher index has no supported article list.");
  const links = new Set<string>();
  for (const list of lists) {
    for (const node of walk(list)) {
      if (node.nodeName !== "a") continue;
      const href = attribute(node, "href");
      if (!href) continue;
      try {
        links.add(publisherArticleUrl(href));
      } catch {
        /* Ignore navigation and external links. */
      }
    }
  }
  const next = nodes.find(
    (node) => node.nodeName === "a" && hasClass(node, "next"),
  );
  let nextUrl: string | null = null;
  const href = next && attribute(next, "href");
  if (href) {
    try {
      nextUrl = publisherIndexUrl(href);
    } catch {
      /* Do not follow unsupported pagination. */
    }
  }
  return { articleUrls: [...links], nextUrl };
}

function walk(root: Node) {
  return walkHtmlNodes(root, {
    maxNodes: LIMITS.maxTreeNodes,
    limitError: "The announcement HTML exceeds the parser limit.",
    includeSkippedElements: true,
  });
}

function summonScheduleImages(
  article: Node,
  sourceUrl: string,
  declaresMultiplePickups: boolean,
) {
  const refs = new Set<string>();
  const scopes = new Set<Node>();
  const scheduleHeadings = new Set<Node>();
  const previousSiblings = new Map<Node, Node>();
  for (const node of walk(article)) {
    const parent = "parentNode" in node ? node.parentNode : null;
    const previous = parent ? previousSiblings.get(parent) : undefined;
    if (
      parent &&
      node.nodeName !== "#comment" &&
      !(node.nodeName === "#text" && "value" in node && !node.value.trim())
    )
      previousSiblings.set(parent, node);
    const paragraph = node.nodeName === "p" ? plainText(node).join(" ") : null;
    const hasScheduleLabel =
      paragraph !== null &&
      /(?:\bsummon"? |\bpickup )schedule\s*:?$/iu.test(paragraph);
    if (
      hasScheduleLabel &&
      !walk(node).some((child) => child.nodeName === "img")
    )
      scheduleHeadings.add(node);
    if (
      (parent && scopes.has(parent)) ||
      hasClass(node, "schedules") ||
      (declaresMultiplePickups &&
        parent === article &&
        hasClass(node, "pu_im_list")) ||
      hasScheduleLabel ||
      (paragraph === "" && previous && scheduleHeadings.has(previous))
    )
      scopes.add(node);
    if (node.nodeName !== "img" || !scopes.has(node)) continue;
    const src = attribute(node, "src");
    if (!src) continue;
    try {
      const url = new URL(src, sourceUrl);
      if (
        url.origin !== PUBLISHER_ORIGIN ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        !/^\/wp-content\/uploads\/(?:[\w-]+\/)+[\w-]+\.(?:png|jpe?g|webp)$/iu.test(
          url.pathname,
        )
      )
        continue;
      if (refs.size === LIMITS.maxScheduleImages && !refs.has(url.href))
        return { urls: [...refs], truncated: true };
      refs.add(url.href);
    } catch {
      continue;
    }
  }
  return { urls: [...refs], truncated: false };
}

function plainText(root: Node, skippedNodes?: ReadonlySet<Node>) {
  const chunks: string[] = [];
  const pending: Array<{ node: Node; closing?: boolean }> = [{ node: root }];
  let count = 0;
  while (pending.length) {
    if (++count > LIMITS.maxTreeNodes * 2)
      throw new Error("The announcement text exceeds the parser limit.");
    const { node, closing } = pending.pop()!;
    if (skippedNodes?.has(node)) continue;
    if (closing) {
      chunks.push("\n");
      continue;
    }
    if (node.nodeName === "#text" && "value" in node) chunks.push(node.value);
    if ("tagName" in node && SKIPPED.has(node.tagName)) continue;
    const block = "tagName" in node && BLOCKS.has(node.tagName);
    if (block) chunks.push("\n");
    if ("tagName" in node && ["td", "th"].includes(node.tagName))
      chunks.push(" ");
    if (block) pending.push({ node, closing: true });
    if ("childNodes" in node)
      for (const child of [...node.childNodes].reverse())
        pending.push({ node: child });
  }
  return chunks
    .join("")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function zoneOffset(zone: string | undefined) {
  if (!zone) return { issue: "MISSING_TIMEZONE" };
  const match = /^([A-Z]+)(?:\s*\(GMT\s*([+-]\s*\d+)\))?$/.exec(zone);
  const offset = ZONE_OFFSETS[match?.[1] ?? ""];
  if (offset === undefined) return { issue: "UNSUPPORTED_TIMEZONE" };
  if (
    match?.[2] !== undefined &&
    Number(match[2].replace(/\s+/gu, "")) !== offset
  )
    return { issue: "CONFLICTING_TIMEZONE_OFFSET" };
  return { offset };
}

function hasEquivalentPacificClocks(text: string) {
  const pair =
    /\b(\d{1,2}):(\d{2}) (P[SD]T(?: \(GMT -\s*[78]\))?)\s*\/\s*(\d{1,2}):(\d{2}) (P[SD]T(?: \(GMT -\s*[78]\))?)(?![\w:+-]|\s*\(GMT)/u.exec(
      text,
    );
  if (!pair) return false;
  const utcMinutes = (hour: string, minute: string, zone: string) => {
    const localHour = Number(hour);
    const localMinute = Number(minute);
    const { offset } = zoneOffset(zone);
    return offset === undefined ||
      localHour >= 24 ||
      localMinute >= MINUTES_PER_HOUR
      ? null
      : (localHour - offset) * MINUTES_PER_HOUR + localMinute;
  };
  const first = utcMinutes(pair[1]!, pair[2]!, pair[3]!);
  const second = utcMinutes(pair[4]!, pair[5]!, pair[6]!);
  return (
    pair[3]!.slice(0, 3) !== pair[6]!.slice(0, 3) &&
    first !== null &&
    first === second
  );
}

function boundary(
  date: string,
  time: string | undefined,
  zone: string | undefined,
) {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = (time ?? "00:00").split(":").map(Number);
  const local = new Date(Date.UTC(year!, month! - 1, day, hour, minute));
  if (
    local.getUTCFullYear() !== year ||
    local.getUTCMonth() + 1 !== month ||
    local.getUTCDate() !== day ||
    local.getUTCHours() !== hour ||
    local.getUTCMinutes() !== minute
  )
    return { value: null, issue: "INVALID_CALENDAR_DATE" };
  const parsedZone = zoneOffset(zone);
  if (parsedZone.issue) return { value: null, issue: parsedZone.issue };
  if (!time) return { value: null, issue: "MISSING_BOUNDARY_TIME" };
  return {
    value: new Date(
      local.getTime() -
        parsedZone.offset! * MINUTES_PER_HOUR * MILLISECONDS_PER_MINUTE,
    ).toISOString(),
  };
}

function namedSubject(label: string) {
  const match = /^"([^"]+)"\s+(.+)$/u.exec(label);
  return match ? { name: match[1]!, label: match[2]! } : null;
}

function resolvedQuestSubject(
  subject: string,
  articleName: string,
  lines: readonly string[],
) {
  const normalise = (value: string) =>
    value.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
  const prefix = `${normalise(subject)}:`;
  const heading = normalise(articleName);
  const titles = new Map<string, string>();
  for (const line of lines) {
    for (const match of line.matchAll(/"([^"\n]+)"/gu)) {
      const title = match[1]!.trim();
      const key = normalise(title);
      // A short subject alone cannot identify a chapter. Its full title must
      // be quoted in the article and appear in that article's heading too.
      if (
        !questSubsection(articleName) &&
        key.startsWith(prefix) &&
        heading.includes(key) &&
        !questSubsection(title)
      )
        titles.set(key, title);
    }
  }
  return {
    name: titles.size === 1 ? [...titles.values()][0]! : subject,
    issue: titles.size > 1 ? "AMBIGUOUS_QUEST_SUBJECT" : null,
  };
}

function questSubsection(label: string) {
  return /\braid\b|\b(?:part|section|act|episode)\s+(?:\d+|[ivx]+)\b/iu.test(
    label.normalize("NFKC"),
  );
}

function periodKind(label: string): AnnouncementPeriodKind {
  const kinds: AnnouncementPeriodKind[] = [];
  if (/maintenance/i.test(label)) kinds.push("MAINTENANCE");
  if (/summon.*period|pickup.*period/i.test(label)) kinds.push("SUMMON");
  if (/exchange period|shop.*period/i.test(label)) kinds.push("SHOP");
  if (
    /(?:quest|chapter|story) (?:period|availability(?: period)?)/i.test(label)
  )
    kinds.push("QUEST");
  if (/login bonus.*period/i.test(label)) kinds.push("LOGIN_BONUS");
  if (/campaign period/i.test(label)) kinds.push("CAMPAIGN");
  if (/event period/i.test(label)) kinds.push("EVENT");
  return kinds.length === 1 ? kinds[0]! : "OTHER";
}

type PickupMember = {
  name: string;
  className: string | null;
  rarity: number;
  ascensionNames?: readonly string[];
};

function pickupSection(
  sourceUrl: string,
  articleContentHash: string,
  sourceSectionId: string | null,
  period: AnnouncementPeriod,
  rawServants: PickupMember[],
  issues: string[],
  explicitSinglePickup = false,
) {
  const evidence = {
    version: 1,
    sourceUrl,
    articleContentHash,
    sourceSectionId,
    periodSourceRecordId: period.sourceRecordId,
    startsAt: period.startsAt,
    endsAt: period.endsAt,
    rawPeriod: period.rawPeriod,
    rawServants,
  };
  if (!rawServants.length) issues.push("PICKUP_ROSTER_UNAVAILABLE");
  if (
    new Set(rawServants.map((member) => JSON.stringify(member))).size !==
    rawServants.length
  )
    issues.push("DUPLICATE_PICKUP_MEMBER");
  return {
    ...evidence,
    ...(explicitSinglePickup ? { explicitSinglePickup: true as const } : {}),
    evidenceHash: sha256Json(evidence),
    status: issues.length
      ? ("HELD" as const)
      : ("EXTRACTED_REVIEW_REQUIRED" as const),
    issues: [...new Set(issues)],
    identityConfirmed: false as const,
    publicationAllowed: false as const,
  };
}

function namedPickupMember(value: string) {
  const match = /^★([1-5])\s*\((SSR|SR|R|UC|C)\)\s+(.+)$/iu.exec(value);
  if (!match) return null;
  const [, stars, rank, name] = match;
  if (!rank || !name) return null;
  const rarity = Number(stars);
  return rarity === SERVANT_RARITY_BY_LABEL[rank.toLowerCase()] &&
    name.length <= GLOBAL_SUMMON_SECTION_LIMITS.maxLabelCharacters
    ? { name, rarity }
    : null;
}

function pickupMemberKey(member: { name: string; rarity: number }) {
  return `${member.rarity}:${normalizeServantName(member.name)}`;
}

function pickupAscensionNames(
  lines: readonly string[],
  members: readonly PickupMember[],
) {
  const namesByKey = new Map<string, Map<string, string[]>>();
  const memberKeys = new Set(members.map(pickupMemberKey));
  for (const line of lines) {
    const claim =
      /^(?:[*-]\s*)?The name displayed for (?<subject>★[^"]+) will change from "(?<from>[^"]+)" to "(?<to>[^"]+)" with Stage [1-4] Ascension\.$/iu.exec(
        line,
      ) ??
      /^(?:[*-]\s*)?The name displayed on (?<from>[^"]+)'s Saint Graph will change to "(?<to>[^"]+)" with Ascension\.$/iu.exec(
        line,
      );
    const {
      subject: subjectText,
      from: fromText,
      to: toText,
    } = claim?.groups ?? {};
    if (!fromText || !toText) continue;
    const parsedSubject = subjectText ? namedPickupMember(subjectText) : null;
    if (subjectText && !parsedSubject) continue;
    const compoundName = normalizeServantName(`${toText} (${fromText})`);
    const unranked =
      !subjectText && !fromText.includes("★") && !toText.includes("★")
        ? members.filter(
            (member) => normalizeServantName(member.name) === compoundName,
          )
        : [];
    const rosterMember = unranked.length === 1 ? unranked[0] : undefined;
    const unrankedUnderRankedSubject =
      parsedSubject !== null &&
      !fromText.includes("★") &&
      !toText.includes("★");
    const unrankedRarity =
      rosterMember?.rarity ??
      (unrankedUnderRankedSubject ? parsedSubject.rarity : null);
    const from =
      unrankedRarity !== null
        ? { name: fromText, rarity: unrankedRarity }
        : namedPickupMember(fromText);
    const to =
      unrankedRarity !== null
        ? { name: toText, rarity: unrankedRarity }
        : namedPickupMember(toText);
    if (!from || to?.rarity !== from.rarity) continue;
    const subject = parsedSubject ?? {
      name: `${to.name} (${from.name})`,
      rarity: from.rarity,
    };
    if (subject?.rarity !== from.rarity) continue;
    const key = pickupMemberKey(subject);
    if (!memberKeys.has(key)) continue;
    const entries = namesByKey.get(key) ?? new Map<string, string[]>();
    entries.set(JSON.stringify([pickupMemberKey(from), pickupMemberKey(to)]), [
      from.name,
      to.name,
    ]);
    namesByKey.set(key, entries);
  }
  return namesByKey;
}

function pickupHeading(value: string) {
  return value
    .replace(/[!.]+$/u, "")
    .trimEnd()
    .normalize("NFD")
    .replace(/(\p{Script=Latin})\p{Mark}+/gu, "$1")
    .replace(/(?<!\S)(["'])(.*?)\1(?=\s|$)/gu, '"$2"')
    .normalize("NFC");
}

const PICKUP_COUNT_WORDS = [
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
];

function declaredPickupCount(value: string) {
  return /^\d+$/u.test(value)
    ? Number(value)
    : PICKUP_COUNT_WORDS.indexOf(value.toLowerCase()) + 1;
}

const CRAFT_ESSENCE_QUANTITY = String.raw`(?:\d+|[a-z]+) (?:Limited Time )?Craft Essences?(?: from the \d{4} (?:Collaboration|Swimsuit) Event| related to the Limited Time Event "[^"★]+")?`;
const CRAFT_ESSENCE_AFTER_PICKUP = new RegExp(
  ` along with ${CRAFT_ESSENCE_QUANTITY}[!.]?$`,
  "iu",
);
const CRAFT_ESSENCE_BEFORE_PICKUP = new RegExp(
  `(?:,? and|, plus|, as well as) ${CRAFT_ESSENCE_QUANTITY},?$`,
  "iu",
);
const SUMMON_WARNING_BOX_CLASSES = [
  "attention",
  "attention_allred",
  "attention_gray",
];

function legacySummonWarningBox(node: Node) {
  if (!hasClass(node, "attention")) return false;
  const content = walk(node);
  const heading = content.find((child) => child.nodeName === "p");
  return (
    heading !== undefined &&
    plainText(heading).join(" ") === "Important:" &&
    content.some(
      (child) =>
        hasClass(child, "strong") &&
        /^About the "Guaranteed Summon" (?:Function|Feature):?$/iu.test(
          plainText(child).join(" "),
        ),
    )
  );
}

function pickupRoster(blocks: readonly Node[]) {
  const members: PickupMember[] = [];
  const rosterBlocks = new Set(blocks);
  let role: "SERVANT" | "CRAFT_ESSENCE" | null = null;
  for (const node of blocks.flatMap(walk)) {
    if (hasClass(node, "pu_txt_red")) {
      const text = plainText(node).join(" ").replace(/^▼\s*/u, "");
      if (
        /^(?:Limited Time |(?:Early Release )?Permanent |Story Summon |New )?Servants?$/iu.test(
          text,
        )
      )
        role = "SERVANT";
      else if (/^(?:Limited Time |Permanent )?Craft Essences?$/iu.test(text))
        role = "CRAFT_ESSENCE";
      else return null;
    }
    if (role === "CRAFT_ESSENCE") continue;
    const indented = hasClass(node, "indent");
    const directPickupRow =
      (node.nodeName === "span" || node.nodeName === "#text") &&
      "parentNode" in node &&
      node.parentNode?.nodeName === "p" &&
      (rosterBlocks.has(node.parentNode) ||
        ("parentNode" in node.parentNode &&
          node.parentNode.parentNode !== null &&
          rosterBlocks.has(node.parentNode.parentNode)));
    if (!indented && !directPickupRow) continue;
    const text = plainText(node).join(" ");
    if (!indented && !/^-\s*★/u.test(text)) continue;
    const member = text.startsWith("-")
      ? namedPickupMember(text.slice(1).trimStart())
      : null;
    if (
      !role ||
      !member ||
      members.length >= GLOBAL_SUMMON_SECTION_LIMITS.maxMembers
    )
      return null;
    members.push({ ...member, className: null });
  }
  return members;
}

function isPickupRosterContinuation(node: Node) {
  if (node.nodeName !== "p") return false;
  const heading = walk(node).find((child) => hasClass(child, "pu_txt_red"));
  return (
    heading !== undefined &&
    plainText(node).join(" ").startsWith(plainText(heading).join(" "))
  );
}

function contentChildren(node: Node): readonly Node[] {
  return "childNodes" in node
    ? node.childNodes.filter(
        (child) =>
          child.nodeName !== "#comment" &&
          !(
            child.nodeName === "#text" &&
            "value" in child &&
            !child.value.trim()
          ),
      )
    : [];
}

function pickupDeclarationAgrees(
  introduction: readonly Node[],
  members: readonly PickupMember[],
  headline: string,
) {
  let declaration: string | undefined;
  const additionalNames: string[] = [];
  for (const node of introduction) {
    if (node.nodeName !== "p") continue;
    const notice = walk(node).find((child) => hasClass(child, "notice"));
    if (!notice) continue;
    const firstHighlight = plainText(notice).join(" ");
    if (!firstHighlight) continue;
    const text = plainText(node).join(" ");
    const start = text.indexOf(firstHighlight);
    if (start < 0) continue;
    for (const sentence of text.slice(start).split(/(?<=[!?])\s+/u)) {
      const addition =
        /^In addition, (?:the )?(?:new )?(?:Limited Time |Permanent |Story Summon )?Servant "(★[^"]+)" will also be available for Pickup[!.]?$/iu.exec(
          sentence,
        );
      if (addition) {
        if (declaration === undefined) return false;
        additionalNames.push(addition[1]!);
        continue;
      }
      const claim = sentence.replace(CRAFT_ESSENCE_AFTER_PICKUP, "");
      const predicate =
        /\s+will be (?:featured(?: alongside [^.!?]+)? in (?:a|this) Pickup Summon|featured as Pickup Servants?|available for Pickup)[!.]?$/iu.exec(
          claim,
        );
      if (!predicate) continue;
      if (declaration !== undefined) return false;
      declaration = claim.slice(0, predicate.index);
    }
  }
  if (declaration === undefined) return false;
  declaration = declaration.replace(CRAFT_ESSENCE_BEFORE_PICKUP, "");
  const countPrefix =
    /^(\d+|[a-z]+) Servants?, including (?:the )?(?:new )?(?:(?:Limited Time |Permanent |Story Summon )?Servants?\s+)?(?="?★)/iu.exec(
      declaration,
    );
  if (countPrefix && additionalNames.length) return false;
  const namesText = declaration.slice(countPrefix?.[0].length ?? 0);
  const quotedName = /"(★[^"]*)"/gu;
  const quotedNames = [...namesText.matchAll(quotedName)].map(
    ([, value]) => value!,
  );
  const unquotedNames = /^★[^"]+$/u.test(namesText)
    ? namesText.split(/(?:,\s*(?:and\s+)?|\s+and\s+)(?=★)/u)
    : null;
  if (!unquotedNames && namesText.replace(quotedName, "").includes("★"))
    return false;
  const primaryNames = unquotedNames ?? quotedNames;
  if (!primaryNames.length) {
    const total =
      /^(\d+|[a-z]+) (?:new )?Servants?(?: including a Limited Time Servant)?(?: related to "[^"★]+")?$/iu.exec(
        declaration,
      )?.[1];
    if (
      !total ||
      additionalNames.length ||
      declaredPickupCount(total) !== members.length
    )
      return false;
    const ssrs = members.filter(({ rarity }) => rarity === 5);
    const headliner = ssrs[0];
    if (ssrs.length !== 1 || !headliner) return false;
    const ending = pickupHeading(`${headliner.name} Pickup Summon`);
    return headline === ending || headline.endsWith(` ${ending}`)
      ? "PARTIAL"
      : false;
  }
  const declared = [...primaryNames, ...additionalNames].map(namedPickupMember);
  const memberKey = ({ name, rarity }: { name: string; rarity: number }) =>
    `${rarity}:${name}`;
  const includedCount = countPrefix?.[1];
  const count = includedCount
    ? declaredPickupCount(includedCount)
    : declared.length;
  if (
    !members.length ||
    members.length !== count ||
    !declared.every((member) => member !== null)
  )
    return false;
  const declaredKeys = new Set(declared.map(memberKey));
  const rosterKeys = new Set(members.map(memberKey));
  return (
    declaredKeys.size === declared.length &&
    rosterKeys.size === members.length &&
    [...declaredKeys].every((key) => rosterKeys.has(key)) &&
    "COMPLETE"
  );
}

const startsCountedPickupClaim = (line: string) =>
  /^This Pickup Summon will feature\b/iu.test(line);

function countedInlinePickupRoster(node: Node, claims: readonly string[]) {
  if (node.nodeName !== "p" || claims.length !== 1) return null;
  const line = plainText(node).find((line) => line === claims[0]);
  const claim =
    line &&
    /^This Pickup Summon will feature (\d+|[a-z]+) Servants?(?: with a connection to "[^"★]+")?:\s+(.+)$/iu.exec(
      line,
    );
  if (!claim) return null;
  const source = claim[2]!;
  const quoted = /"(★[^"]+?)(,?)"/gu;
  if (
    source.includes("#") ||
    !/^#(?:,\s+#)*(?:,?\s+and\s+#)?[!.]?$/iu.test(source.replace(quoted, "#$2"))
  )
    return null;
  const members = [...source.matchAll(quoted)].map((match) =>
    namedPickupMember(match[1]!),
  );
  if (
    members.length !== declaredPickupCount(claim[1]!) ||
    members.length > GLOBAL_SUMMON_SECTION_LIMITS.maxMembers ||
    !members.every((member) => member !== null) ||
    new Set(members.map(({ name }) => normalizeServantName(name))).size !==
      members.length
  )
    return null;
  return members.map((member) => ({ ...member, className: null }));
}

function namedProsePickupRoster(
  introduction: readonly Node[],
  headline: string,
) {
  const end = introduction.findIndex(
    (node) => node.nodeName !== "p" || !plainText(node).length,
  );
  const lines = introduction
    .slice(0, end === -1 ? introduction.length : end)
    .flatMap((node) => plainText(node));
  const rankedClaims = lines.filter(
    (line) =>
      !/^Plus, (?:Limited Time )?Craft Essences\b/iu.test(line) &&
      line.includes('"★'),
  );
  const [primaryClaim, additionalClaim] = rankedClaims;
  if (!primaryClaim || rankedClaims.length > 2) return null;
  const claim =
    /^(?:New Servant "(★[^"]+)" makes (?:his|her|their) debut|"(★[^"]+?)" (?:a new Servant appearing in "[^"★]+?",? )?will be summonable for a limited time only)[!.]$/iu.exec(
      primaryClaim,
    );
  const label = (claim?.[1] ?? claim?.[2])?.replace(/,$/u, "");
  const member = label ? namedPickupMember(label) : null;
  if (!member) return null;
  if (additionalClaim) {
    const additionalLabel =
      /^Plus, "(★[^"]+)" will also be summonable with an increased drop rate[!.]$/iu.exec(
        additionalClaim,
      )?.[1];
    const additional = additionalLabel
      ? namedPickupMember(additionalLabel)
      : null;
    if (
      !additional ||
      normalizeServantName(additional.name) ===
        normalizeServantName(member.name) ||
      !lines.some((line) =>
        /^The Limited Time Servant and Pickup Servant will have an increased drop rate for the duration of the Pickup Summon Period[!.]$/iu.test(
          line,
        ),
      )
    )
      return null;
    return [member, additional].map((entry) => ({ ...entry, className: null }));
  }
  if (
    pickupHeading(`${member.name} Pickup Summon`) !== headline ||
    !lines.some((line) =>
      /^During the Pickup Summon period, the (?:new|Limited Time) Servant(?: and (?:Limited Time )?Craft Essences)? will have an increased drop rate[!.]$/iu.test(
        line,
      ),
    )
  )
    return null;
  return [{ ...member, className: null }];
}

function inlinePickupRoster(
  introduction: readonly Node[],
  lines: readonly string[],
  headline: string,
) {
  const [first] = introduction;
  if (
    !first ||
    lines.some((line) =>
      /\b(?:rotat(?:ion|es?|ing)|changes? (?:daily|each day)|respective featured periods)\b|\bPickup Summon \(Daily\)/iu.test(
        line,
      ),
    )
  )
    return null;
  const countedClaims = lines.filter(startsCountedPickupClaim);
  return countedClaims.length
    ? countedInlinePickupRoster(first, countedClaims)
    : namedProsePickupRoster(introduction, headline);
}

function singlePickupSection(
  article: Node,
  lines: readonly string[],
  periods: readonly AnnouncementPeriod[],
  sourceUrl: string,
  articleContentHash: string,
  title: string,
) {
  const pickupPeriods = periods.filter(
    (period) =>
      period.kind === "SUMMON" &&
      !period.issues.includes(FRIEND_POINT_PERIOD_ISSUE),
  );
  const period = pickupPeriods[0];
  if (
    pickupPeriods.length !== 1 ||
    !period?.startsAt ||
    !period.endsAt ||
    period.issues.length
  )
    return null;
  const headline = pickupHeading(title.replace(/^(?:\[[^\]]+\]\s*)+/u, ""));
  const nodes = contentChildren(article);
  const pickups = walk(article).filter(
    (node) =>
      (hasClass(node, "attention_gold") ||
        hasClass(node, "attention") ||
        (node.nodeName === "p" &&
          "parentNode" in node &&
          node.parentNode === article)) &&
      plainText(node).join(" ").startsWith("[Pickup]"),
  );
  const pickup = pickups[0];
  if (pickups.length > 1) return null;
  const periodHeading = (node: Node) => {
    const match = /^(.+) Period:\s+(.+)$/u.exec(plainText(node).join(" "));
    if (!match) return null;
    const heading = match[1]!.replace(/^"(.+)"$/u, "$1");
    return pickupHeading(heading) === headline ? match[2] : null;
  };
  const dates = nodes.filter(
    (node) => node.nodeName === "p" && periodHeading(node),
  );
  const date = dates[0];
  if (dates.length !== 1 || !date || periodHeading(date) !== period.rawPeriod)
    return null;
  const dateIndex = nodes.indexOf(date);
  if (!pickup) {
    const members = inlinePickupRoster(
      nodes.slice(dateIndex + 1),
      lines,
      headline,
    );
    return members
      ? pickupSection(sourceUrl, articleContentHash, null, period, members, [])
      : null;
  }
  const pickupIndex = nodes.indexOf(pickup);
  if (dateIndex >= pickupIndex) return null;
  let rosterEnd = pickupIndex + 1;
  if (pickup.nodeName === "p")
    while (
      rosterEnd < nodes.length &&
      isPickupRosterContinuation(nodes[rosterEnd]!)
    )
      rosterEnd++;

  const members = pickupRoster(nodes.slice(pickupIndex, rosterEnd));
  if (!members?.length) return null;
  const beforeRoster = nodes.slice(dateIndex + 1, pickupIndex);
  if (beforeRoster.some((node) => node.nodeName === "hr")) return null;
  const afterRoster = nodes.slice(rosterEnd);
  const separator = afterRoster.findIndex(
    (node) => node.nodeName === "hr" || legacySummonWarningBox(node),
  );
  if (separator === -1) return null;
  const agreement = pickupDeclarationAgrees(
    [...beforeRoster, ...afterRoster.slice(0, separator)],
    members,
    headline,
  );
  if (!agreement) return null;
  const ascensionNames = pickupAscensionNames(lines, members);
  return pickupSection(
    sourceUrl,
    articleContentHash,
    null,
    period,
    members.map((member) => {
      const names = ascensionNames.get(pickupMemberKey(member));
      return names?.size === 1
        ? { ...member, ascensionNames: [...names.values()][0]! }
        : member;
    }),
    [...ascensionNames.values()].some((names) => names.size > 1)
      ? ["PICKUP_ASCENSION_NAME_CONFLICT"]
      : [],
    agreement === "COMPLETE",
  );
}

function legacyDailyLineup(paragraphs: readonly Node[]) {
  const lists = paragraphs
    .filter((node) => node.nodeName === "p")
    .map((node) => plainText(node))
    .filter((lines) => lines.includes("[Daily Lineup]"));
  const [lines] = lists;
  if (lists.length !== 1 || !lines) return new Map<string, number>();

  const ranks = new Map<string, number>();
  const servantHeading = /^▼\s*(?:Limited Time|Pickup) Servants$/u;
  let inLineup = false;
  for (const [index, line] of lines.entries()) {
    if (line === "[Daily Lineup]") {
      if (!servantHeading.test(lines[index - 1] ?? ""))
        return new Map<string, number>();
      inLineup = true;
      continue;
    }
    if (!inLineup) continue;
    if (servantHeading.test(line)) {
      inLineup = false;
      continue;
    }
    const member = line.startsWith("-")
      ? namedPickupMember(line.slice(1).trimStart())
      : null;
    if (
      !member ||
      ranks.has(member.name) ||
      ranks.size >= GLOBAL_SUMMON_SECTION_LIMITS.maxMembers
    )
      return new Map<string, number>();
    ranks.set(member.name, member.rarity);
  }
  return ranks;
}

function legacyPickupLineupSections(
  article: Node,
  periods: readonly AnnouncementPeriod[],
  sourceUrl: string,
  articleContentHash: string,
  title: string,
) {
  const headline = pickupHeading(title.replace(/^(?:\[[^\]]+\]\s*)+/u, ""));
  const isLineupHeading = (node: Node) => {
    if (node.nodeName !== "p") return false;
    const match = /^"(.+)" (?:Pickup )?Lineup\s*:\s*$/iu.exec(
      plainText(node).join(" "),
    );
    return match !== null && pickupHeading(match[1]!) === headline;
  };
  const children = contentChildren(article);
  const tables = new Map<Node, number>();
  for (const [index, node] of children.entries()) {
    const container = isLineupHeading(node) ? children[index + 1] : node;
    if (!container) continue;
    if (container !== node && container.nodeName === "table") {
      tables.set(container, index);
      continue;
    }
    if (!hasClass(container, "table_box")) continue;
    if (container === node && !contentChildren(container).some(isLineupHeading))
      continue;
    for (const child of walk(container))
      if (child.nodeName === "table" && !tables.has(child))
        tables.set(child, index);
  }
  const [candidate] = tables;
  if (tables.size !== 1 || !candidate) return [];
  const [table, headingIndex] = candidate;
  const rows = walk(table).filter((node) => node.nodeName === "tr");
  const cells = (node: Node | undefined, tag: "th" | "td") =>
    node && "childNodes" in node
      ? node.childNodes.filter((child) => child.nodeName === tag)
      : [];
  const header = cells(rows[0], "th").map((node) => plainText(node).join(" "));
  if (
    header.length !== 2 ||
    header[0] !== "Pickup Period" ||
    !["Daily Pickup", "Daily Lineup", "Pickup Servants"].includes(header[1]!)
  )
    return [];
  const secondHeader = cells(rows[1], "th").map((node) =>
    plainText(node).join(" "),
  );
  if (secondHeader.length && secondHeader.join("|") !== "All Days") return [];

  const usedPeriods = new Set<string>();
  const sections: ReturnType<typeof pickupSection>[] = [];
  let lineupRanks: Map<string, number> | undefined;
  for (const row of rows.slice(secondHeader.length ? 2 : 1)) {
    const columns = cells(row, "td");
    if (
      columns.length !== 2 ||
      cells(row, "th").length ||
      columns.some((cell) =>
        ["rowspan", "colspan"].some((attr) => attribute(cell, attr)),
      )
    )
      return [];
    const clock = plainText(columns[0]!).join(" ");
    const matches = periods.filter((period) => period.rawPeriod === clock);
    const period = matches[0];
    if (
      matches.length !== 1 ||
      !period?.startsAt ||
      !period.endsAt ||
      !["OTHER", "SUMMON"].includes(period.kind) ||
      usedPeriods.has(period.sourceRecordId) ||
      period.issues.some((issue) => issue !== "UNRESOLVED_PERIOD_CONTEXT")
    )
      return [];
    const names = plainText(columns[1]!);
    if (!names.length || names.length > GLOBAL_SUMMON_SECTION_LIMITS.maxMembers)
      return [];
    const roster: PickupMember[] = [];
    for (const label of names) {
      const member = /^★([1-5])\s+(.+)$/u.exec(label);
      const name = member?.[2] ?? label;
      const rarity = member
        ? Number(member[1])
        : (lineupRanks ??= legacyDailyLineup(
            children.slice(0, headingIndex),
          )).get(name);
      if (
        rarity === undefined ||
        name.length > GLOBAL_SUMMON_SECTION_LIMITS.maxLabelCharacters
      )
        return [];
      roster.push({ name, rarity, className: null });
    }
    usedPeriods.add(period.sourceRecordId);
    sections.push(
      pickupSection(sourceUrl, articleContentHash, null, period, roster, []),
    );
  }
  if (lineupRanks) {
    const members = sections.flatMap((section) => section.rawServants);
    if (
      sections.some(
        ({ rawServants }) =>
          new Set(rawServants.map(({ name }) => name)).size !==
          rawServants.length,
      ) ||
      new Set(members.map(({ name }) => name)).size !== lineupRanks.size ||
      members.some(({ name, rarity }) => lineupRanks.get(name) !== rarity)
    )
      return [];
  }
  return sections;
}

function summonSections(
  article: Node | undefined,
  periods: readonly AnnouncementPeriod[],
  sourceUrl: string,
  articleContentHash: string,
) {
  const normalize = (value: string) => value.replace(/\s+/gu, " ").trim();
  const label = /^Pickup Summon Period\s*:/i;
  const columns = ["class", "rarity", "servant"] as const;
  const selected = periods.filter(
    (period) =>
      period.kind === "SUMMON" &&
      normalize(period.context)
        .toLowerCase()
        .endsWith(
          normalize(`pickup summon period: ${period.rawPeriod}`).toLowerCase(),
        ),
  );
  if (!article || !selected.length) return [];
  const nodes = walk(article);
  const text = new Map<Node, string>();
  const value = (node: Node) => {
    let result = text.get(node);
    if (result === undefined) {
      result = normalize(plainText(node).join(" "));
      text.set(node, result);
    }
    return result;
  };
  const blocks = nodes.filter(
    (node) => /^(?:p|h[1-6])$/u.test(node.nodeName) && label.test(value(node)),
  );
  const headings = nodes.filter(
    (node) =>
      /^(?:p|h[1-6])$/u.test(node.nodeName) &&
      /^Pickup Servants\s*:\s*$/i.test(value(node)),
  );
  const tables = nodes.filter((node) => {
    if (node.nodeName !== "table") return false;
    const header = walk(node).find((child) => child.nodeName === "tr");
    const cells =
      header && "childNodes" in header
        ? header.childNodes
            .filter((child) => child.nodeName === "th")
            .map(value)
        : [];
    return (
      cells.length === columns.length &&
      cells.map((cell) => cell.toLowerCase()).join("|") === columns.join("|")
    );
  });
  const order = new Map(nodes.map((node, index) => [node, index]));
  const cache = new Map<
    Node,
    { nodes: Node[]; dates: Node[]; tables: Node[]; headings: Node[] }
  >();
  const scope = (node: Node) => {
    let entry = cache.get(node);
    if (!entry) {
      const children = walk(node),
        members = new Set(children);
      entry = {
        nodes: children,
        dates: blocks.filter((child) => members.has(child)),
        tables: tables.filter((child) => members.has(child)),
        headings: headings.filter((child) => members.has(child)),
      };
      cache.set(node, entry);
    }
    return entry;
  };
  const sections = selected.map((period, index) => {
    const issues = [...period.issues];
    const block = blocks[index];
    const rawServants: { name: string; className: string; rarity: number }[] =
      [];
    let container: ReturnType<typeof scope> | null = null;
    if (
      !block ||
      blocks.length !== selected.length ||
      !value(block).endsWith(normalize(period.rawPeriod))
    )
      issues.push("PICKUP_DATE_BLOCK_UNRESOLVED");
    else {
      let ancestor: Node | null = block;
      for (
        let depth = 0;
        ancestor && depth < GLOBAL_SUMMON_SECTION_LIMITS.maxScopeDepth;
        depth++
      ) {
        // An article-wide date/table association would cross sibling sections.
        if (ancestor === article) break;
        const current = scope(ancestor);
        if (current.dates.length > 1) break;
        if (
          current.dates.length === 1 &&
          current.tables.length === 1 &&
          current.headings.length === 1 &&
          order.get(block)! < order.get(current.headings[0]!)! &&
          order.get(current.headings[0]!)! < order.get(current.tables[0]!)!
        ) {
          container = current;
          break;
        }
        ancestor = "parentNode" in ancestor ? ancestor.parentNode : null;
      }
      if (!container) issues.push("PICKUP_SECTION_SCOPE_UNRESOLVED");
    }
    const table = container?.tables[0];
    if (table) {
      const tableNodes = walk(table);
      if (
        tableNodes.some((node) => node !== table && node.nodeName === "table")
      )
        issues.push("NESTED_PICKUP_TABLE_UNSUPPORTED");
      const rows = tableNodes.filter((node) => node.nodeName === "tr");
      if (rows.length - 1 > GLOBAL_SUMMON_SECTION_LIMITS.maxMembers)
        issues.push("PICKUP_MEMBER_LIMIT_EXCEEDED");
      else
        for (const row of rows.slice(1)) {
          const cells =
            "childNodes" in row
              ? row.childNodes.filter((node) => node.nodeName === "td")
              : [];
          const values = cells.map(value).filter(Boolean);
          if (
            values.length !== columns.length ||
            cells.some(
              (cell) =>
                attribute(cell, "rowspan") &&
                attribute(cell, "rowspan") !== "1",
            )
          ) {
            issues.push("PICKUP_ROW_UNRESOLVED");
            continue;
          }
          const [className, stars, name] = values as [string, string, string];
          const match =
            /^(★{1,5})(?:\s*(?:\((SSR|SR|R|UC|C)\)|(SSR|SR|R|UC|C)))?$/u.exec(
              stars,
            );
          const rarity = match?.[1]?.length ?? 0;
          const rankLabel = match?.[2] ?? match?.[3];
          if (
            !rarity ||
            (rankLabel &&
              SERVANT_RARITY_BY_LABEL[rankLabel.toLowerCase()] !== rarity) ||
            name.length > GLOBAL_SUMMON_SECTION_LIMITS.maxLabelCharacters ||
            className.length > GLOBAL_SUMMON_SECTION_LIMITS.maxLabelCharacters
          ) {
            issues.push("PICKUP_ROW_UNRESOLVED");
            continue;
          }
          rawServants.push({ name, className, rarity });
        }
    }
    const sectionId = container?.nodes
      .filter(
        (node) =>
          order.get(node)! <= order.get(block!)! && attribute(node, "id"),
      )
      .at(-1);
    let sourceSectionId = sectionId ? attribute(sectionId, "id")! : null;
    if (
      sourceSectionId &&
      sourceSectionId.length > GLOBAL_SUMMON_SECTION_LIMITS.maxLabelCharacters
    ) {
      issues.push("SOURCE_SECTION_ID_TOO_LONG");
      sourceSectionId = null;
    }
    return pickupSection(
      sourceUrl,
      articleContentHash,
      sourceSectionId,
      period,
      rawServants,
      issues,
    );
  });
  const counts = new Map<string, number>();
  for (const section of sections)
    if (section.sourceSectionId)
      counts.set(
        section.sourceSectionId,
        (counts.get(section.sourceSectionId) ?? 0) + 1,
      );
  return sections.map((section) =>
    section.sourceSectionId && counts.get(section.sourceSectionId)! > 1
      ? {
          ...section,
          status: "HELD" as const,
          issues: [...section.issues, "DUPLICATE_SOURCE_SECTION_ID"],
        }
      : section,
  );
}

type SummonClaimScope = "ARTICLE" | "PICKUP" | "GENERAL_WARNING" | "UNRESOLVED";

function linkedNoticeDetails(node: Node, sourceUrl: string) {
  if (
    node.nodeName !== "p" ||
    !/^"[^"]+" Details\s*:\s*$/iu.test(plainText(node).join(" "))
  )
    return false;
  const links = walk(node).filter((child) => child.nodeName === "a");
  if (links.length !== 1) return false;
  const href = attribute(links[0]!, "href");
  if (!href || !walk(links[0]!).some((child) => child.nodeName === "img"))
    return false;
  try {
    return publisherArticleUrl(href) !== sourceUrl;
  } catch {
    return false;
  }
}

function summonFormatEvidence(
  article: Node | undefined,
  articleName: string,
  sourceUrl: string,
  lines: readonly string[],
  unsupportedContexts: readonly string[],
  sections: ReturnType<typeof summonSections>,
  periods: readonly AnnouncementPeriod[],
) {
  const normalize = (value: string) => value.replace(/\s+/gu, " ").trim();
  const parsedNonOtherRanges = [
    ...new Set(
      periods
        .filter(
          (period) => period.issues.length === 0 && period.kind !== "OTHER",
        )
        .map((period) => normalize(period.rawPeriod)),
    ),
  ].sort((a, b) => b.length - a.length);
  const withoutParsedPeriods = (value: string) => {
    let remaining = value;
    for (const rawPeriod of parsedNonOtherRanges)
      remaining = remaining.replaceAll(rawPeriod, "");
    return remaining;
  };
  const editorialStamp =
    /^(?:\((?:Added|Updated|Fixed) on (?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:st|nd|rd|th)?\)|\[(?:Added|Updated) on \d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}\s+(?:PST|PDT)(?:\s*\(GMT\s*-[78]\))?\])$/iu;
  const publisherUrlPattern =
    /https:\/\/webview\.fate-go\.us\/\d{4}\/[a-zA-Z0-9_-]+\/?/gu;
  const hasNamedOrIsoDate = (value: string) =>
    /\d{4}[-/]\d|\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d/iu.test(
      value,
    );
  const hasShortDate = (value: string) => /\b\d{1,2}[/-]\d{1,2}\b/u.test(value);
  const hasRelativeDay = (value: string) =>
    /\b(?:today|tomorrow|tonight|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/iu.test(
      value,
    );
  const hasCalendarDate = (value: string) =>
    hasNamedOrIsoDate(value) || hasShortDate(value) || hasRelativeDay(value);
  const hasScheduleClaim = (value: string) =>
    /\b(?:schedule|correction|starts?|ends?|until|from|period|available)\b/iu.test(
      value,
    );
  const unresolvedCalendar = (value: string) => {
    const cleaned = value.replace(publisherUrlPattern, "");
    return (
      hasNamedOrIsoDate(cleaned) ||
      /\d{1,2}:\d{2}/u.test(cleaned) ||
      (hasScheduleClaim(cleaned) &&
        (hasShortDate(cleaned) || hasRelativeDay(cleaned)))
    );
  };
  const nodes = article ? walk(article) : [];
  const order = new Map(nodes.map((node, index) => [node, index]));
  const warningHeadings = nodes.filter(
    (node) =>
      attribute(node, "id") === "summonInfo" &&
      "parentNode" in node &&
      node.parentNode === article &&
      /^Summon (?:Information|Info) (?:&|and) Warnings$/iu.test(
        normalize(plainText(node).join(" ")),
      ),
  );
  const warningHeading =
    warningHeadings.length === 1 ? warningHeadings[0] : undefined;
  const hasWarningHeading = nodes.some(
    (node) =>
      "parentNode" in node &&
      node.parentNode === article &&
      (hasClass(node, "summonInfo_title") ||
        attribute(node, "id") === "summonInfo"),
  );
  const warningBoxes = new Set(
    nodes.filter((node) => {
      if (!("parentNode" in node) || node.parentNode !== article) return false;
      if (
        warningHeading &&
        order.get(node)! > order.get(warningHeading)! &&
        SUMMON_WARNING_BOX_CLASSES.some((className) =>
          hasClass(node, className),
        )
      )
        return true;
      if (
        !hasWarningHeading &&
        (hasClass(node, "attention_red") ||
          SUMMON_WARNING_BOX_CLASSES.some((className) =>
            hasClass(node, className),
          )) &&
        /^(?:About the Once a Day 1x Paid Saint Quartz Summon\s*:|Important:\s+About the "Guaranteed Summon" (?:Function|Feature)\s*:)/iu.test(
          plainText(node).join(" "),
        )
      )
        return true;
      return legacySummonWarningBox(node);
    }),
  );
  const pickupIds = new Set(
    sections.map((section) => section.sourceSectionId).filter(Boolean),
  );
  const scopeFor = (node: Node): SummonClaimScope => {
    let ancestor: Node | null = node;
    for (
      let depth = 0;
      ancestor &&
      ancestor !== article &&
      depth < GLOBAL_SUMMON_SECTION_LIMITS.maxScopeDepth;
      depth++
    ) {
      if (
        hasClass(ancestor, "servant_container") ||
        pickupIds.has(attribute(ancestor, "id") ?? "")
      )
        return "PICKUP";
      if (warningBoxes.has(ancestor)) return "GENERAL_WARNING";
      ancestor = "parentNode" in ancestor ? ancestor.parentNode : null;
    }
    return ancestor && ancestor !== article ? "UNRESOLVED" : "ARTICLE";
  };
  const negative =
    /\b(?:not|never|cannot|except|unless|excluded|ineligible)\b|\b(?:can't|won't|isn't|aren't)\b/iu;
  const ignoredCounterClauses = new Map<string, number>();
  let counterClauseCount = 0;
  const claims: {
    scope: SummonClaimScope;
    kind: string;
    contentHash: string;
    nodeIndex: number;
  }[] = [];
  const claimKeys = new Set<string>();
  let claimLimitExceeded = false;
  const record = (
    scope: SummonClaimScope,
    kind: string,
    text: string,
    node: Node,
  ) => {
    const contentHash = sha256Text(text);
    const nodeIndex = order.get(node)!;
    const key = `${scope}/${kind}/${nodeIndex}/${contentHash}`;
    if (claimKeys.has(key)) return;
    if (claims.length >= GLOBAL_SUMMON_SECTION_LIMITS.maxFormatClaims) {
      claimLimitExceeded = true;
      return;
    }
    claimKeys.add(key);
    claims.push({ scope, kind, contentHash, nodeIndex });
  };
  const ignoreScheduleClause = (
    scope: SummonClaimScope,
    kind: string,
    clause: string,
    node: Node,
  ) => {
    if (counterClauseCount >= GLOBAL_SUMMON_SECTION_LIMITS.maxFormatClaims)
      claimLimitExceeded = true;
    else {
      ignoredCounterClauses.set(
        clause,
        (ignoredCounterClauses.get(clause) ?? 0) + 1,
      );
      counterClauseCount++;
    }
    record(scope, kind, clause, node);
  };
  const dateNotice =
    /^((?:Release Date|Date of Addition|Unlockable for Free From):) (.+)$/iu;
  const ancillaryClock = (value: string) => {
    const clock = RELEASE.exec(value);
    return (
      !!clock &&
      clock[0] === value &&
      !boundary(
        clock.groups!.start!,
        clock.groups!.startTime,
        clock.groups!.startZone,
      ).issue
    );
  };
  const nonPickupDateClause = (
    sentence: string,
    scope: SummonClaimScope,
    previous: string | undefined,
  ) => {
    const match = RELEASE.exec(sentence);
    if (!match || !ancillaryClock(match[0])) return false;
    const before = sentence.slice(0, match.index).replace(/^[-*]\s*/u, "");
    const after = sentence.slice(match.index + match[0].length);
    if (unresolvedCalendar(before + after)) return false;
    return (
      (before === "As of " &&
        /^, Servants whose True Names are hidden will be referred to by their True Name\b[^.!?]*[.!]$/iu.test(
          after,
        )) ||
      (/^The following Servant\(s\) will be added to Story Summon(?: and Friend Point Summon)? (?:on|at) $/iu.test(
        before,
      ) &&
        /^(?: after the Pickup Summon ends)?[.!]$/iu.test(after)) ||
      (/^The following Craft Essence\(s\) will (?:be removed from Story Summon(?: and added to Friend Point Summon)?|become available through Tutorial Summon) on $/iu.test(
        before,
      ) &&
        /^[.!]$/u.test(after)) ||
      (/^The following Craft Essence will be added to Story Summon when "[^"]+ Pickup Summon" ends on $/iu.test(
        before,
      ) &&
        /^[.!]$/u.test(after)) ||
      (before ===
        "However, they will be available through this Summon until " &&
        /^[.!]$/u.test(after) &&
        /\bThe following Craft Essence\(s\) will be removed from Story Summon\b/iu.test(
          previous ?? "",
        ) &&
        sections.length === 1 &&
        boundary(
          match.groups!.start!,
          match.groups!.startTime,
          match.groups!.startZone,
        ).value === sections[0]?.endsAt) ||
      (scope === "GENERAL_WARNING" &&
        before === "Beginning on " &&
        /^, once a day only you can expend one Paid Saint Quartz to perform a "1x Summon"\.$/iu.test(
          after,
        )) ||
      (/^(?:Stage 3 and further Ascension will become possible|They will become eligible for Special Ascension) upon clearing .+ or after $/iu.test(
        before,
      ) &&
        !/\b(?:pickup|summon|lineup)\b/iu.test(before) &&
        /^[.!]$/u.test(after)) ||
      (/^The Spirit Origin Release Quest for .+ can be unlocked .+, to be unlocked at $/iu.test(
        before,
      ) &&
        !/\b(?:pickup|summon|lineup)\b/iu.test(before) &&
        /^[.!]$/u.test(after)) ||
      (before === "After " &&
        /^, the conditions to unlock the Spirit Origin Release Quest for [^.!?]+ will change to raising [^.!?]+ to Stage 3 Ascension only\.$/iu.test(
          after,
        ))
    );
  };
  const declaredCounts: { servants: number; pickups: number }[] = [];
  let standardElevenSummon = false,
    freeQuartzAndTickets = false,
    contradictoryFormat = false;
  for (const node of nodes) {
    const paragraph = /^(?:p|h[1-6])$/u.test(node.nodeName);
    const bareCell =
      node.nodeName === "td" &&
      !walk(node).some(
        (child) => child.nodeName === "p" || child.nodeName === "table",
      );
    if (!paragraph && !bareCell) continue;
    const scope = scopeFor(node);
    const nodeLines = plainText(node);
    const nodeText = normalize(nodeLines.join(" "));
    const releaseText = normalize(nodeLines.slice(0, 2).join(" "));
    const datedNotice = dateNotice.exec(releaseText);
    if (
      datedNotice &&
      ancillaryClock(datedNotice[2]!) &&
      node.nodeName === "p" &&
      scope === "ARTICLE" &&
      "parentNode" in node &&
      node.parentNode
    ) {
      const siblings = contentChildren(node.parentNode);
      const previous = siblings[siblings.indexOf(node) - 1];
      if (
        previous?.nodeName === "p" &&
        /\b(?:Rank Up Quests?|Trial Quests?|Interludes?)\b/iu.test(
          plainText(previous).join(" "),
        ) &&
        !/\b(?:Pickup Summon|Pickup Lineup)\b/iu.test(
          plainText(previous).join(" "),
        )
      )
        ignoreScheduleClause(scope, "QUEST_RELEASE_CLOCK", releaseText, node);
    }
    const sentences = nodeText.split(/(?<=[.!?])\s+/u);
    const linesAndSentences = [
      nodeLines,
      sentences,
      ...nodeLines.map((line) => line.split(/(?<=[.!?])\s+/u)),
    ];
    const ancillaryClauses = new Set<string>();
    for (const clauses of linesAndSentences)
      for (const clause of clauses)
        if (nonPickupDateClause(clause, scope, undefined))
          ancillaryClauses.add(clause);
    for (const clause of ancillaryClauses)
      ignoreScheduleClause(scope, "NON_PICKUP_CLOCK", clause, node);
    for (const [index, clause] of sentences.entries())
      if (
        !ancillaryClauses.has(clause) &&
        nonPickupDateClause(clause, scope, sentences[index - 1])
      )
        ignoreScheduleClause(scope, "NON_PICKUP_CLOCK", clause, node);
    if (!paragraph) continue;
    const stampLines = nodeLines.filter((line) => editorialStamp.test(line));
    if (stampLines.length) {
      const remainder = normalize(
        withoutParsedPeriods(
          nodeLines.filter((line) => !editorialStamp.test(line)).join(" "),
        ).replace(publisherUrlPattern, ""),
      );
      const harmlessStampParagraph =
        remainder.length === 0 ||
        ((/^(?:(?:The )?Maintenance scheduled for\b.*\bwill overlap with the Summon Period\b|There will be a scheduled maintenance\b)/iu.test(
          remainder,
        ) ||
          (/^(?:A )?Servant Rank Up Quests?\b/iu.test(remainder) &&
            !/\b(?:Pickup Summon|Pickup Lineup)\b/iu.test(remainder)) ||
          /\b(?:will also be ongoing|Please see the articles linked below|For (?:further )?information about)\b/iu.test(
            remainder,
          )) &&
          !unresolvedCalendar(remainder));
      for (const stamp of stampLines) {
        const previousLine = nodeLines[nodeLines.indexOf(stamp) - 1] ?? "";
        if (
          harmlessStampParagraph ||
          (/^[-*]\s*The "Spirit Origin Release Quest" for .+ can be unlocked\b/iu.test(
            previousLine,
          ) &&
            !/\b(?:Pickup|Summon|Lineup)\b/iu.test(previousLine) &&
            !unresolvedCalendar(remainder))
        )
          ignoreScheduleClause(scope, "EDITORIAL_STAMP", stamp, node);
      }
    }
    const ascensionUnlockStamp =
      /^\[(?:Until|After)\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}\s+(?:PST|PDT)\s*\(GMT\s*-[78]\)\]$/iu;
    const ascensionStampLines = nodeLines.filter((line) =>
      ascensionUnlockStamp.test(normalize(line)),
    );
    if (ascensionStampLines.length) {
      const remainder = normalize(
        withoutParsedPeriods(
          nodeLines
            .filter((line) => !ascensionUnlockStamp.test(normalize(line)))
            .join(" "),
        ).replace(publisherUrlPattern, ""),
      );
      if (
        /\b(?:Spirit Origin Release Quest|Sealed Saint Graphs?|Stage 3 and Further Ascension)\b/iu.test(
          nodeText,
        ) &&
        !/\b(?:Pickup|Summon Period|Lineup|Daily)\b/iu.test(nodeText) &&
        !unresolvedCalendar(remainder)
      ) {
        for (const stampLine of ascensionStampLines)
          ignoreScheduleClause(
            scope,
            "ASCENSION_UNLOCK_STAMP",
            normalize(stampLine),
            node,
          );
      }
    }
    for (const sentence of sentences) {
      if (sentence.length > LIMITS.maxContextCharacters) {
        if (
          /\b(?:summon|pickup|servants?|quartz|tickets?)\b|\d{1,2}:\d{2}/iu.test(
            sentence,
          )
        )
          claimLimitExceeded = true;
        continue;
      }
      if (scope === "PICKUP" && [...sentence.matchAll(RANGE)].length)
        record(scope, "PICKUP_PERIOD", sentence, node);
      const ordinarySubject = /^(?:[-*]\s*)?(?:Each|Every) 11x Summon\b/iu.test(
        sentence,
      );
      if (
        (ordinarySubject && negative.test(sentence)) ||
        (/\b(?:Free Saint Quartz|Summon Tickets)\b/iu.test(sentence) &&
          /\b(?:cannot|excluded|ineligible)\b|\bnot (?:be )?(?:used|accepted|count|included|allowed|eligible|usable)|\bcan't\b/iu.test(
            sentence,
          ) &&
          /\b(?:this|these) (?:Pickup )?Summons?\b/iu.test(sentence) &&
          !/\b(?:1x|once a day|Story Summon|Friend Point Summon)\b/iu.test(
            sentence,
          ))
      ) {
        contradictoryFormat = true;
        record(scope, "CONFLICTING_FORMAT", sentence, node);
      }
      const clocks = [...sentence.matchAll(/\b\d{1,2}:\d{2}\b/gu)];
      const reset = /\b(?:reset|resets|resetting)\b/iu.test(sentence);
      const daily = /\b(?:each day|every day|daily)\b/iu.test(sentence);
      const paidCounter =
        /^(?:[-*]\s*)?(?:The\s+)?(?:count for (?:the\s+)?)?["“]?1x Summon["”]? for (?:one|1) Paid Saint Quartz\b/iu.test(
          sentence,
        );
      const pickupExample =
        /^For (?:example|instance),?\b/iu.test(sentence) &&
        /\bDaily Pickup Summon\b/iu.test(sentence) &&
        /\bSummon Count\b/iu.test(sentence);
      const generalCounterPolicy =
        /^In addition, summons will be counted individually for each Summon Period that the Pickup Lineup changes for a Daily Pickup Summon\.$/iu.test(
          sentence,
        );
      const counterClock =
        (clocks.length === 1 ||
          (clocks.length === 2 && hasEquivalentPacificClocks(sentence))) &&
        reset &&
        daily &&
        (paidCounter || pickupExample) &&
        !hasCalendarDate(sentence) &&
        !hasScheduleClaim(sentence) &&
        !negative.test(sentence);
      if (scope === "GENERAL_WARNING" && (counterClock || generalCounterPolicy))
        ignoreScheduleClause(
          scope,
          counterClock ? "COUNTER_CLOCK" : "COUNTER_POLICY",
          sentence,
          node,
        );
      if (scope === "PICKUP" || scope === "UNRESOLVED") continue;
      if (
        !negative.test(sentence) &&
        !/\b(?:if|may|might|could|provided|when|only|example|instance)\b/iu.test(
          sentence,
        ) &&
        /^(?:[-*]\s*)?(?:Each|Every) 11x Summon (?:is guaranteed to (?:include|contain)|guarantees)\b/iu.test(
          sentence,
        ) &&
        /\b(?:one|1) ★4 \(SR\) or (?:above|higher) card\b/iu.test(sentence) &&
        /\b(?:one|1) ★3 \(R\) or (?:above|higher) Servant\b/iu.test(sentence)
      ) {
        standardElevenSummon = true;
        record(scope, "ORDINARY_GUARANTEE", sentence, node);
      }
      if (
        !negative.test(sentence) &&
        !/\b(?:if|unless|except|only|provided|when|example|instance)\b/iu.test(
          sentence,
        ) &&
        /\bPaid Saint Quartz\b/iu.test(sentence) &&
        /\bFree Saint Quartz\b/iu.test(sentence) &&
        /\bSummon Tickets\b/iu.test(sentence) &&
        /\b(?:are all included|all count|can be used|are accepted)\b/iu.test(
          sentence,
        ) &&
        /\b(?:Summon Count|(?:these|this|the) (?:Pickup )?Summons?)\b/iu.test(
          sentence,
        )
      ) {
        freeQuartzAndTickets = true;
        record(scope, "SUMMON_CURRENCIES", sentence, node);
      }
      if (
        scope === "ARTICLE" &&
        !negative.test(sentence) &&
        !/\b(?:if|at least|up to|more than|less than|approximately|example|instance)\b/iu.test(
          sentence,
        ) &&
        /\b(?:will be|are) featured\b/iu.test(sentence)
      ) {
        for (const match of sentence.matchAll(
          /(\d+) Servants\b[^.!?]*?\b(?:in|across) (\d+) Pickup Summons?\b/giu,
        )) {
          if (
            declaredCounts.length >=
            GLOBAL_SUMMON_SECTION_LIMITS.maxFormatClaims
          ) {
            claimLimitExceeded = true;
            break;
          }
          declaredCounts.push({
            servants: Number(match[1]),
            pickups: Number(match[2]),
          });
          record(scope, "DECLARED_PICKUPS", sentence, node);
        }
      }
    }
  }
  const withoutCounterClauses = (value: string) => {
    let remaining = normalize(value);
    for (const [clause, occurrences] of ignoredCounterClauses)
      for (let occurrence = 0; occurrence < occurrences; occurrence++)
        remaining = remaining.replace(clause, "");
    return remaining;
  };
  const sourceText = normalize(lines.join(" "));
  const scheduleText = withoutCounterClauses(sourceText);
  const formatText = `${articleName} ${sourceText}`;
  const namedRestriction =
    /\b(?:GSSR|Destiny Order)\b|guaranteed ★5 \(SSR\) Servant Summon/iu;
  const linkedDetails = new Set(
    namedRestriction.test(sourceText) && article && "childNodes" in article
      ? article.childNodes.filter((node) =>
          linkedNoticeDetails(node, sourceUrl),
        )
      : [],
  );
  const namedFormatText = linkedDetails.size
    ? plainText(article!, linkedDetails).join(" ")
    : sourceText;
  const formatScheduleText = `${articleName} ${scheduleText}`;
  return {
    claims,
    claimLimitExceeded,
    declaredCounts,
    standardElevenSummon,
    freeQuartzAndTickets,
    contradictoryFormat,
    unresolvedDates:
      unsupportedContexts.some(
        (context) =>
          context.length >= LIMITS.maxContextCharacters ||
          unresolvedCalendar(
            withoutParsedPeriods(withoutCounterClauses(context)),
          ),
      ) ||
      unresolvedCalendar(scheduleText.replace(RANGE, "")) ||
      (hasScheduleClaim(articleName) && unresolvedCalendar(articleName)),
    restricted:
      /\bFriend Point Summon\b/iu.test(articleName) ||
      namedRestriction.test(`${articleName} ${namedFormatText}`) ||
      /\bonly (?:male|female) Servants(?: \([^()]+\)|, including [^.,!]+,)? will be summonable\b/iu.test(
        sourceText,
      ) ||
      /\b(?:paid[- ]only|paid Saint Quartz only|only (?:with |using )?paid Saint Quartz|requires? paid Saint Quartz|paid Saint Quartz must be used for this summon)\b/iu.test(
        formatText,
      ),
    rotating:
      /\b(?:daily (?:rotating |rotation )?pickup|rotating (?:pickup summons?|summon lineups?)|pickup summons? on a (?:rotating schedule|daily rotation))\b/iu.test(
        formatScheduleText,
      ) ||
      formatScheduleText
        .split(/[.!?]/u)
        .some(
          (sentence) =>
            /\bpickup (?:lineup|servants?)\b/iu.test(sentence) &&
            /\b(?:rotates?|rotation|changes? (?:daily|each day))\b/iu.test(
              sentence,
            ),
        ),
  };
}

export function parsePublisherAnnouncement(
  body: string,
  sourceUrl: string,
  retrievedAt: Date,
) {
  const url = publisherArticleUrl(sourceUrl);
  if (!Number.isFinite(retrievedAt.getTime()))
    throw new Error("The retrieval time is invalid.");
  if (Buffer.byteLength(body, "utf8") > LIMITS.maxBodyBytes)
    throw new Error("The announcement body exceeds the parser limit.");
  const nodes = walk(parse(body));
  const article = nodes.find((node) => hasClass(node, "article"));
  const titleNode = nodes.find((node) => hasClass(node, "title-box"));
  const title =
    titleNode && walk(titleNode).find((node) => hasClass(node, "title"));
  const fallback = nodes.find((node) => node.nodeName === "title");
  const name = plainText(title ?? fallback ?? parse(""))
    .join(" ")
    .slice(0, LIMITS.maxTitleCharacters);
  const summonTitle = /^(?:\[[^\]]+\]\s*)*\[Summon\]/iu.test(name);
  const issues: string[] = [];
  const periods: AnnouncementPeriod[] = [];
  const compactPeriods: AnnouncementPeriod[] = [];
  const unsupportedDateContexts: string[] = [];
  if (!article) issues.push("MISSING_ARTICLE_CONTENT");
  if (article && walk(article).some((node) => node.nodeName === "iframe"))
    issues.push("EMBEDDED_CONTENT_NOT_FETCHED");
  const lines = article ? plainText(article) : [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    const matches = [...line.matchAll(RANGE)];
    const releaseLabel =
      /^(?:quest|chapter|story) (?:release date|available from)\s*:?\s*$/i;
    if (!matches.length) {
      const match = RELEASE.exec(line);
      const label = match ? line.slice(0, match.index).trim() : "";
      const releaseContext = label || (lines[index - 1] ?? "");
      const subject = namedSubject(releaseContext);
      if (match && releaseLabel.test(subject?.label ?? releaseContext)) {
        if (
          periods.length + compactPeriods.length >=
          LIMITS.maxPeriodsPerArticle
        )
          throw new Error("The announcement has too many date ranges.");
        const groups = match.groups!;
        const start = boundary(
          groups.start!,
          groups.startTime,
          groups.startZone,
        );
        const resolved = subject
          ? resolvedQuestSubject(subject.name, name, lines)
          : null;
        periods.push({
          sourceRecordId: `${new URL(url).pathname}:period:${periods.length}`,
          kind: "QUEST",
          ...(subject
            ? { subjectName: resolved!.name, articleNameAllowed: false }
            : {}),
          context: lines
            .slice(Math.max(0, index - LIMITS.contextLines), index + 1)
            .join("\n")
            .slice(-LIMITS.maxContextCharacters),
          rawPeriod: match[0],
          startsAt: start.value,
          endsAt: null,
          startTimezone: groups.startZone ?? null,
          endTimezone: null,
          issues: [
            start.issue,
            resolved?.issue,
            questSubsection(
              `${subject?.name ?? ""} ${subject?.label ?? releaseContext}`,
            )
              ? "UNSUPPORTED_QUEST_SUBSECTION"
              : null,
          ].filter((issue): issue is string => !!issue),
          publicationAllowed: false,
        });
        continue;
      }
    }
    if (
      !matches.length &&
      (/\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b/.test(line) ||
        (periodKind(line) !== "OTHER" &&
          !lines
            .slice(index + 1, index + 3)
            .some((nextLine) => [...nextLine.matchAll(RANGE)].length)))
    ) {
      if (unsupportedDateContexts.length >= LIMITS.maxPeriodsPerArticle)
        throw new Error(
          "The announcement has too many unsupported date contexts.",
        );
      unsupportedDateContexts.push(
        lines
          .slice(Math.max(0, index - 1), index + 2)
          .join("\n")
          .slice(0, LIMITS.maxContextCharacters),
      );
    }
    const compactMatches = line.matchAll(COMPACT_RANGE);
    for (const [position, match] of [...matches, ...compactMatches].entries()) {
      if (periods.length + compactPeriods.length >= LIMITS.maxPeriodsPerArticle)
        throw new Error("The announcement has too many date ranges.");
      const compact = position >= matches.length;
      const groups = match.groups!;
      const range = rangeBoundaries(groups);
      const context = lines
        .slice(Math.max(0, index - LIMITS.contextLines), index + 1)
        .join("\n")
        .slice(-LIMITS.maxContextCharacters);
      const inlineLabel = line.slice(0, match.index).trim();
      const label = inlineLabel.length ? inlineLabel : (lines[index - 1] ?? "");
      const subject = namedSubject(label);
      const kind = compact
        ? "OTHER"
        : /\[New Chapter\]/i.test(name) &&
            /^"([^"]+)"/.test(inlineLabel) &&
            name.includes(/^"([^"]+)"/.exec(inlineLabel)![1]!) &&
            /will be available for a limited time during\s*$/i.test(inlineLabel)
          ? "QUEST"
          : periodKind(
              subject && /^period\s*:?$/i.test(subject.label)
                ? `${subject.name} ${subject.label}`
                : (subject?.label ?? label),
            );
      const periodIssues = range.issues;
      const friendPointPeriod =
        kind === "SUMMON" &&
        subject !== null &&
        /^period\s*:?$/iu.test(subject.label) &&
        /\bFriend Point Summon$/iu.test(subject.name);
      if (friendPointPeriod) periodIssues.push(FRIEND_POINT_PERIOD_ISSUE);
      const resolved =
        subject && kind === "QUEST"
          ? resolvedQuestSubject(subject.name, name, lines)
          : null;
      if (resolved?.issue) periodIssues.push(resolved.issue);
      if (kind === "OTHER") periodIssues.push("UNRESOLVED_PERIOD_CONTEXT");
      if (
        kind === "QUEST" &&
        questSubsection(`${subject?.name ?? ""} ${subject?.label ?? label}`)
      )
        periodIssues.push("UNSUPPORTED_QUEST_SUBSECTION");
      const target = compact ? compactPeriods : periods;
      target.push({
        sourceRecordId: `${new URL(url).pathname}:${compact ? "compact-period" : "period"}:${target.length}`,
        kind,
        articleNameAllowed:
          compact || friendPointPeriod || (subject && kind === "QUEST")
            ? false
            : kind !== "CAMPAIGN" || periods.length === 0,
        ...(resolved ? { subjectName: resolved.name } : {}),
        context,
        rawPeriod: match[0],
        ...range,
        issues: periodIssues,
        publicationAllowed: false,
      });
    }
  }
  if (!periods.length) issues.push("NO_SUPPORTED_DATE_RANGES");
  periods.push(...compactPeriods);
  let wrappedCount = 0;
  if (article && summonTitle)
    for (const cell of walk(article)) {
      if (cell.nodeName !== "td") continue;
      const fragments = plainText(cell);
      if (fragments.length !== 2) continue;
      const rawPeriod = fragments.join(" ");
      const match = [
        ...rawPeriod.matchAll(RANGE),
        ...rawPeriod.matchAll(COMPACT_RANGE),
      ].find((candidate) => candidate[0] === rawPeriod);
      if (!match?.groups?.startTime || !match.groups.endTime) continue;
      if (periods.length >= LIMITS.maxPeriodsPerArticle)
        throw new Error("The announcement has too many date ranges.");
      const range = rangeBoundaries(match.groups);
      periods.push({
        ...range,
        sourceRecordId: `${new URL(url).pathname}:wrapped-period:${wrappedCount++}`,
        kind: "OTHER",
        articleNameAllowed: false,
        context: fragments.join("\n").slice(0, LIMITS.maxContextCharacters),
        rawPeriod,
        issues: [...range.issues, "UNRESOLVED_PERIOD_CONTEXT"],
        publicationAllowed: false,
      });
    }
  if (unsupportedDateContexts.length) issues.push("UNEXTRACTED_DATE_CONTEXT");
  const contentHash = `sha256:${sha256Text(body)}`;
  const pickups = summonSections(article, periods, url, contentHash);
  const declaresMultiplePickups =
    summonTitle &&
    lines.some((line) => {
      const count = /\b(?:in|across) (\d+|[a-z]+) Pickup Summons\b/iu.exec(
        line,
      )?.[1];
      return count !== undefined && declaredPickupCount(count) > 1;
    });
  const scheduleImages =
    article && summonScheduleImages(article, url, declaresMultiplePickups);
  if (!pickups.length && summonTitle && article)
    pickups.push(
      ...legacyPickupLineupSections(article, periods, url, contentHash, name),
    );
  if (
    summonTitle &&
    article &&
    !declaresMultiplePickups &&
    pickups.every(
      (section) =>
        section.sourceSectionId === null && !section.rawServants.length,
    ) &&
    !scheduleImages?.urls.length
  ) {
    const section = singlePickupSection(
      article,
      lines,
      periods,
      url,
      contentHash,
      name,
    );
    if (section) pickups.splice(0, pickups.length, section);
  }
  const hasSummonEvidence = pickups.length > 0 || summonTitle;
  const relatedArticleUrls = new Set<string>();
  if (hasSummonEvidence && article)
    for (const node of walk(article)) {
      const href = attribute(node, "href");
      if (node.nodeName !== "a" || !href) continue;
      try {
        const related = publisherArticleUrl(new URL(href, url).href);
        if (related !== url) relatedArticleUrls.add(related);
        if (relatedArticleUrls.size > LIMITS.maxRelatedArticles) break;
      } catch {
        continue;
      }
    }
  if (relatedArticleUrls.size > LIMITS.maxRelatedArticles)
    issues.push("RELATED_ARTICLE_LIMIT_EXCEEDED");
  return {
    sourceKind: "PUBLISHER_ANNOUNCEMENT" as const,
    sourceUrl: url,
    sourceRecordId: new URL(url).pathname,
    name,
    retrievedAt: retrievedAt.toISOString(),
    contentHash,
    ...(scheduleImages?.urls.length
      ? { summonScheduleImageUrls: scheduleImages.urls }
      : {}),
    ...(scheduleImages?.truncated
      ? { summonScheduleImagesTruncated: true }
      : {}),
    ...(hasSummonEvidence
      ? {
          summonFormatEvidence: summonFormatEvidence(
            article,
            name,
            url,
            lines,
            unsupportedDateContexts,
            pickups,
            periods,
          ),
        }
      : {}),
    ...(pickups.length ? { summonSections: pickups } : {}),
    ...(hasSummonEvidence && (pickups.length || relatedArticleUrls.size)
      ? {
          relatedArticleUrls: [...relatedArticleUrls]
            .sort()
            .slice(0, LIMITS.maxRelatedArticles),
        }
      : {}),
    periods,
    unsupportedDateContexts,
    issues,
    publicationAllowed: false as const,
  };
}
