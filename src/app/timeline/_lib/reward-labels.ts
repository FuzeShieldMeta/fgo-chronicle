import servants from "~/data/atlas-servant-names.json";
import chapters from "~/data/story-chapters.json";

const servantNames: Record<string, string> = servants.names;

const japaneseScriptPattern = /[\u3040-\u30ff\u3400-\u9fff]/u;
const japaneseTextOrBracketPattern =
  /[\u3040-\u30ff\u3400-\u9fff『』「」【】]/u;

const sectionUnitLabels: Record<string, string> = {
  節: "Section",
  幕: "Act",
  話: "Episode",
  章: "Chapter",
  日: "Day",
};

const kanjiDigits: Record<string, number> = {
  〇: 0,
  零: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

const fallbackTypeLabels: Record<string, string> = {
  QUEST_CLEAR: "Quest Clear",
  CHALLENGE_QUEST: "Challenge Quest",
  EVENT_SHOP: "Event Shop",
  LIMITED_MISSION: "Event Mission",
  MASTER_MISSION: "Master Mission",
  LOGIN_BONUS: "Login Bonus",
  MAINTENANCE: "Maintenance Compensation",
  POINT_REWARD: "Point Reward",
  LOTTERY: "Lottery Reward",
  MANA_PRISM_EXCHANGE: "Mana Prism Exchange",
  PRE_CAMPAIGN: "Pre-Release Campaign",
  SOCIAL_CAMPAIGN: "Social Campaign",
  LOGIN_MILESTONE: "Login Milestone",
};

export type RewardLabelContext = {
  eventName?: string | null;
  sourceType?: string | null;
};

const normalise = (value: string) => value.replace(/\s+/g, " ").trim();

function toHalfWidth(value: string): string {
  return value
    .replace(/\u3000/gu, " ")
    .replace(/[０-９Ａ-Ｚａ-ｚ]/gu, (char) =>
      String.fromCharCode(char.charCodeAt(0) - 0xfee0),
    )
    .replace(/－/gu, "-")
    .replace(/Ⅰ/gu, "I")
    .replace(/Ⅱ/gu, "II")
    .replace(/Ⅲ/gu, "III")
    .replace(/Ⅳ/gu, "IV");
}

function parseJapaneseNumber(raw: string): number | null {
  const ascii = toHalfWidth(raw).trim();
  if (/^\d+$/u.test(ascii)) return Number(ascii);

  let total = 0;
  let current = 0;
  for (const char of ascii) {
    if (char === "百") {
      total += (current || 1) * 100;
      current = 0;
    } else if (char === "十") {
      total += (current || 1) * 10;
      current = 0;
    } else if (char in kanjiDigits) {
      current = current * 10 + kanjiDigits[char]!;
    } else {
      return null;
    }
  }
  const value = total + current;
  return value > 0 ? value : null;
}

function stripCornerBrackets(value: string): string {
  const trimmed = normalise(toHalfWidth(value));
  const wrapped = /^[『「](.+)[』」]$/u.exec(trimmed);
  return wrapped ? wrapped[1]!.trim() : trimmed;
}

function cleanEnglishBrackets(value: string): string {
  const cleaned = value
    .replace(/【([^】]+)】/gu, (_, inner: string) => `[${inner.trim()}] `)
    .replace(/『([^』]+)』/gu, (_, inner: string) => inner.trim())
    .replace(/「([^」]+)」/gu, (_, inner: string) => inner.trim())
    .replace(/\s{2,}/g, " ")
    .trim();

  // Strip a redundant bracketed campaign prefix when the title already begins
  // with that exact prefix, e.g. "Campaign Name: [Campaign Name] Clear 7 quests".
  const repeatedPrefix = /^([^:]+?)\s*:\s*\[([^\]]+)\]\s*(.+)$/u.exec(cleaned);
  if (
    repeatedPrefix &&
    normalise(repeatedPrefix[1]!).toLowerCase() ===
      normalise(repeatedPrefix[2]!).toLowerCase()
  ) {
    return `${repeatedPrefix[1]!.trim()}: ${repeatedPrefix[3]!.trim()}`;
  }
  return cleaned;
}

function nonEmptyEventName(context?: RewardLabelContext): string | null {
  const trimmed = context?.eventName?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

function fallbackEnglishLabel(context?: RewardLabelContext): string {
  const eventName = nonEmptyEventName(context);
  const typeLabel =
    (context?.sourceType ? fallbackTypeLabels[context.sourceType] : null) ??
    "Event Reward";
  return eventName ? `${eventName} — ${typeLabel}` : typeLabel;
}

export function hasJapaneseRewardText(value: string): boolean {
  return japaneseScriptPattern.test(value);
}

export function englishRewardLabel(
  original: string,
  context?: RewardLabelContext,
): string {
  const trimmed = original.trim();
  if (!trimmed) return original;

  const rankUp = /^強化クエスト\s+(.+?)(?:\s+(\d+))?$/u.exec(trimmed);
  if (rankUp) {
    const name = servantNames[rankUp[1] ?? ""];
    if (name) {
      return `${name} — Rank Up Quest${rankUp[2] ? ` ${rankUp[2]}` : ""}`;
    }
    return `Rank Up Quest${rankUp[2] ? ` ${rankUp[2]}` : ""}`;
  }

  const normalisedOriginal = normalise(trimmed);
  const section = /^『(.+)』の「第(\d+)節」をクリアせよ$/u.exec(
    normalisedOriginal,
  );
  if (section) {
    const chapter = chapters.find(
      (candidate) => normalise(candidate.originalName) === section[1],
    );
    if (chapter) return `Clear section ${section[2]} of ${chapter.name}.`;
  }

  const story = /^『(.+)』をクリアせよ$/u.exec(normalisedOriginal);
  if (story) {
    const chapter = chapters.find(
      (candidate) => normalise(candidate.originalName) === story[1],
    );
    if (chapter) return `Clear ${chapter.name}.`;
  }

  const clearQuest = /^Clear (.+?)\.+$/u.exec(trimmed);
  if (clearQuest) {
    const inner = clearQuest[1]!.trim();
    const isRankUp = /^強化クエスト\s+/u.test(inner);
    const translated = englishRewardLabel(inner, context);
    if (translated !== inner) {
      const cleaned = translated.replace(/\.+$/u, "");
      return `${isRankUp ? "Complete" : "Clear"} ${cleaned}.`;
    }
    if (japaneseTextOrBracketPattern.test(inner)) {
      return `Clear ${fallbackEnglishLabel(context)}.`;
    }
  }

  const unwrapped = stripCornerBrackets(trimmed);

  if (unwrapped === "伝承結晶") {
    return context?.sourceType === "EVENT_SHOP"
      ? "Event Shop — Crystallised Lore"
      : "Crystallised Lore";
  }
  if (unwrapped === "聖杯") {
    return context?.sourceType === "EVENT_SHOP"
      ? "Event Shop — Holy Grail"
      : "Holy Grail";
  }
  if (unwrapped === "呼符") {
    return context?.sourceType === "EVENT_SHOP"
      ? "Event Shop — Summon Ticket"
      : "Summon Ticket";
  }

  if (unwrapped.startsWith("【高難易度】")) {
    return "Challenge Quest";
  }

  if (unwrapped.startsWith("冠位認定戦")) {
    return "Grand Duel — Certification Quest";
  }

  const trialQuest = /^(.+?)体験クエスト$/u.exec(unwrapped);
  if (trialQuest) {
    const rawServant = toHalfWidth(trialQuest[1]!).trim();
    const servant = servantNames[rawServant];
    if (servant) return `${servant} Trial Quest`;
    const eventName = nonEmptyEventName(context);
    return eventName ? `${eventName} — Trial Quest` : "Trial Quest";
  }

  if (/^(?:プロローグ|序幕|序章)(?:[\s].*)?$/u.test(unwrapped)) {
    return "Main Quest — Prologue";
  }
  if (/^(?:エピローグ|終幕|終章)(?:[\s].*)?$/u.test(unwrapped)) {
    return "Main Quest — Epilogue";
  }

  const interlude =
    /^幕間(?:[\s]*([0-9一二三四五六七八九十]+))?(?:[\s].*)?$/u.exec(unwrapped);
  if (interlude) {
    const num = interlude[1] ? parseJapaneseNumber(interlude[1]) : null;
    return num ? `Interlude ${num}` : "Interlude";
  }

  const numberedSection =
    /^(?:メインクエスト[\s]*)?第([0-9一二三四五六七八九十百]+)(節|幕|話|章|日)(?:[\s].*|$)/u.exec(
      unwrapped,
    );
  if (numberedSection) {
    const num = parseJapaneseNumber(numberedSection[1]!);
    const unit = sectionUnitLabels[numberedSection[2]!] ?? "Section";
    if (num !== null) return `Main Quest — ${unit} ${num}`;
  }

  const clearNumberedMain =
    /^『メインクエスト[\s　]*第([0-9０-９一二三四五六七八九十百]+)(節|幕|話|章|日)』をクリアせよ$/u.exec(
      normalisedOriginal,
    );
  if (clearNumberedMain) {
    const num = parseJapaneseNumber(clearNumberedMain[1]!);
    const unit = sectionUnitLabels[clearNumberedMain[2]!] ?? "Section";
    if (num !== null) return `Clear Main Quest — ${unit} ${num}.`;
  }

  if (/^(?:すべて|全て)のミッションをクリアせよ$/u.test(unwrapped)) {
    return "Complete all event missions";
  }
  if (/^パネルミッションをコンプリートせよ$/u.test(unwrapped)) {
    return "Complete all panel missions";
  }

  const missionCount = /^ミッションを(\d+)個クリアせよ$/u.exec(unwrapped);
  if (missionCount) {
    return `Complete ${missionCount[1]} event missions`;
  }

  const traitDefeat = /^『.+?』特性を持つ敵を(\d+)体倒せ$/u.exec(unwrapped);
  if (traitDefeat) {
    return `Defeat ${traitDefeat[1]} trait-specific enemies`;
  }

  if (unwrapped.includes("メンテナンス")) {
    return "Maintenance compensation";
  }

  if (!japaneseScriptPattern.test(trimmed)) {
    return cleanEnglishBrackets(trimmed);
  }

  return fallbackEnglishLabel(context);
}
