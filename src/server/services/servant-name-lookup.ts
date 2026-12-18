import { JP_PUBLISHER_SERVANT_ALIASES } from "../../shared/publisher-servant-aliases";
import { servantClassKey } from "../../shared/servant-class.mjs";

const CLASS_SUFFIXES = new Map([
  ["セイバー", "saber"],
  ["アーチャー", "archer"],
  ["ランサー", "lancer"],
  ["ライダー", "rider"],
  ["キャスター", "caster"],
  ["アサシン", "assassin"],
  ["バーサーカー", "berserker"],
  ["ルーラー", "ruler"],
  ["アヴェンジャー", "avenger"],
  ["ムーンキャンサー", "moonCancer"],
  ["アルターエゴ", "alterEgo"],
  ["フォーリナー", "foreigner"],
  ["プリテンダー", "pretender"],
  ["シールダー", "shielder"],
  ["ビースト", "beast"],
  ["アンビースト", "beast"],
]);

const CANONICAL_CLASS_KEYS = [...new Set(CLASS_SUFFIXES.values())];

// Atlas JP stores playable Beast variants under class-specific internal keys.
const BEAST_CATALOGUE_CLASS_KEYS = new Set([
  "beast",
  "beasteresh",
  "unbeastolgamarie",
]);

// Hiragana へ/べ/ぺ are visually indistinguishable from katakana ヘ/ベ/ペ in JP
// fonts and occasionally appear as typos inside katakana table names (e.g. べディヴィエール).
const VISUALLY_EQUIVALENT_KATAKANA: Readonly<Record<string, string>> = {
  へ: "ヘ",
  べ: "ベ",
  ぺ: "ペ",
};

export type ServantCatalogueEntry = {
  collectionNo: number;
  name: string;
  originalName: string;
  aliases?: readonly string[];
  rarity: number;
  className: string;
};

export const normalizeServantName = (name: string) =>
  name.normalize("NFKC").replace(/\s+/gu, "").toLowerCase();

export function jpServantClass(label: string) {
  return CLASS_SUFFIXES.get(normalizeServantName(label)) ?? null;
}

export function jpServantClassFromAssetKey(key: string) {
  return (
    CANONICAL_CLASS_KEYS.find(
      (value) => value.toLowerCase() === key.toLowerCase(),
    ) ?? null
  );
}

export function matchesJpServantClass(
  catalogueClass: string,
  sourceClass: string,
) {
  const catalogueKey = servantClassKey(catalogueClass);
  const sourceKey = servantClassKey(sourceClass);
  return (
    catalogueKey === sourceKey ||
    (sourceKey === "beast" && BEAST_CATALOGUE_CLASS_KEYS.has(catalogueKey))
  );
}

export function servantNameIndex(catalogue: readonly ServantCatalogueEntry[]) {
  const names = new Map<string, ServantCatalogueEntry[]>();
  for (const servant of catalogue) {
    const publisher = JP_PUBLISHER_SERVANT_ALIASES.get(servant.collectionNo);
    const verifiedAliases =
      publisher?.canonicalName === servant.originalName &&
      matchesJpServantClass(servant.className, publisher.className) &&
      servant.rarity === publisher.rarity
        ? publisher.names
        : [];
    for (const name of new Set([
      normalizeServantName(servant.name),
      normalizeServantName(servant.originalName),
      ...(servant.aliases ?? []).map(normalizeServantName),
      ...verifiedAliases.map(normalizeServantName),
    ])) {
      const group = names.get(name) ?? [];
      if (
        !group.some(
          (candidate) => candidate.collectionNo === servant.collectionNo,
        )
      )
        group.push(servant);
      names.set(name, group);
    }
  }
  return names;
}

export function lookupServantName(
  name: string,
  names: ReturnType<typeof servantNameIndex>,
  declaredClass?: string | null,
  declaredRarity?: number | null,
) {
  const normalized = normalizeServantName(name);
  const exact = names.get(normalized);
  if (exact?.length)
    return { named: exact, classHint: null, nameParts: [normalized] };
  const pair = /^([^()]+)\(([^()]+)\)$/u.exec(name.normalize("NFKC").trim());
  if (declaredRarity != null && pair) {
    const [, first, second] = pair;
    for (const [rawBase, label] of [
      [first!, second!],
      [second!, first!],
    ] as const) {
      const epithet = /^([a-z]+(?: [a-z]+)?) of .+$/iu.exec(label.trim());
      if (!epithet || names.has(normalizeServantName(label))) continue;
      const className = jpServantClassFromAssetKey(
        servantClassKey(epithet[1]!),
      );
      if (!className) continue;
      const base = normalizeServantName(rawBase);
      const variants = names.get(base);
      if (!variants?.length) continue;
      const candidates = variants.filter(
        (servant) =>
          servantClassKey(servant.className) === servantClassKey(className) &&
          (!declaredClass ||
            matchesJpServantClass(servant.className, declaredClass)) &&
          servant.rarity === declaredRarity,
      );
      return {
        named: candidates.length === 1 ? candidates : [],
        classHint: { label, className },
        nameParts: [base],
      };
    }
  }
  // Keep the longest exact catalogue prefix, including literal variant suffixes.
  // Each remaining parenthesis must name the same identity or constrain its class.
  const rawParentheticals = [
    ...name.normalize("NFKC").matchAll(/\(([^()]+)\)/gu),
  ].map((match) => match[1]!.trim());
  const openings = [...normalized.matchAll(/\(/gu)].map((match) => match.index);
  for (const index of openings.reverse()) {
    const base = normalized.slice(0, index);
    const suffix = normalized.slice(index);
    const prefix = names.get(base);
    if (!prefix?.length || !/^(?:\([^()]+\))+$/u.test(suffix)) continue;
    let named = prefix;
    let classHint: { label: string; className: string } | null = null;
    const nameParts = [base];
    const suffixParts = [...suffix.matchAll(/\(([^()]+)\)/gu)].map(
      (match) => match[1]!,
    );
    const rawOffset = rawParentheticals.length - suffixParts.length;
    for (const [partIndex, part] of suffixParts.entries()) {
      const className =
        jpServantClass(part) ??
        jpServantClassFromAssetKey(servantClassKey(part));
      if (className) {
        classHint ??= { label: part, className };
        named = named.filter((servant) =>
          matchesJpServantClass(servant.className, className),
        );
      } else {
        const aliases = names.get(part);
        if (!aliases?.length) {
          let epithetClass: string | undefined;
          let isClassSuffixEpithet = false;
          for (const [label, value] of CLASS_SUFFIXES) {
            if (part.endsWith(`の${label}`) && part.length > label.length + 1) {
              epithetClass = value;
              isClassSuffixEpithet = true;
              break;
            }
            if (
              declaredRarity != null &&
              part.startsWith(`${label}・`) &&
              part.length > label.length + 1
            ) {
              epithetClass = value;
              break;
            }
          }
          if (!epithetClass && declaredRarity != null && rawOffset >= 0) {
            const rawPart = rawParentheticals[rawOffset + partIndex];
            const englishEpithet = rawPart
              ? /^([a-z]+(?: [a-z]+)?) of .+$/iu.exec(rawPart)
              : null;
            if (englishEpithet?.[1]) {
              epithetClass =
                jpServantClassFromAssetKey(
                  servantClassKey(englishEpithet[1]),
                ) ?? undefined;
            }
          }
          const requiredClass = classHint?.className ?? declaredClass;
          if (
            epithetClass &&
            (requiredClass
              ? epithetClass === requiredClass
              : named.length === 1 && isClassSuffixEpithet)
          ) {
            const candidates = named.filter(
              (servant) =>
                matchesJpServantClass(servant.className, epithetClass) &&
                (declaredRarity == null || servant.rarity === declaredRarity),
            );
            if (candidates.length === 1) {
              classHint ??= { label: part, className: epithetClass };
              named = candidates;
              continue;
            }
          }
          return { named: [], classHint, nameParts };
        }
        const ids = new Set(aliases.map((servant) => servant.collectionNo));
        named = named.filter((servant) => ids.has(servant.collectionNo));
        nameParts.push(part);
      }
    }
    return { named, classHint, nameParts };
  }
  if (declaredClass && declaredRarity != null) {
    const pair = /^([^()]+)\(([^()]+)\)$/u.exec(normalized);
    if (pair && !names.has(pair[1]!) && !jpServantClass(pair[2]!)) {
      const candidates = (names.get(pair[2]!) ?? []).filter(
        ({ className, rarity }) =>
          className === declaredClass && rarity === declaredRarity,
      );
      if (candidates.length === 1)
        return {
          named: candidates,
          classHint: null,
          nameParts: [pair[1]!, pair[2]!],
        };
    }
  }
  return { named: [], classHint: null, nameParts: [normalized] };
}

export function lookupVisuallyEquivalentKatakanaName(
  name: string,
  names: ReturnType<typeof servantNameIndex>,
  declaredClass: string,
  declaredRarity: number,
) {
  const normalized = normalizeServantName(name);
  const aligned = normalized.replace(
    /[へべぺ]/gu,
    (kana) => VISUALLY_EQUIVALENT_KATAKANA[kana]!,
  );
  if (
    normalized === aligned ||
    !/\p{Script=Katakana}/u.test(normalized) ||
    !/^[\p{Script=Katakana}ー・へべぺ]+$/u.test(normalized)
  )
    return undefined;
  return names
    .get(aligned)
    ?.filter(
      ({ className, rarity }) =>
        rarity === declaredRarity &&
        matchesJpServantClass(className, declaredClass),
    );
}
