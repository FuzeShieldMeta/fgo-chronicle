const standard = new Map([
  ["saber", "Saber"],
  ["archer", "Archer"],
  ["lancer", "Lancer"],
  ["rider", "Rider"],
  ["caster", "Caster"],
  ["assassin", "Assassin"],
  ["berserker", "Berserker"],
]);

/** @param {string} name */
export function isStandardServantClass(name) {
  return standard.has(servantClassKey(name));
}

const labels = new Map([
  ...standard,
  ["ruler", "Ruler"],
  ["avenger", "Avenger"],
  ["mooncancer", "Moon Cancer"],
  ["alterego", "Alter Ego"],
  ["foreigner", "Foreigner"],
  ["pretender", "Pretender"],
  ["shielder", "Shielder"],
  ["beast", "Beast"],
]);

export const servantClassLabels = [...labels.values()];

/** Compare Atlas keys with existing display labels without treating EXTRA as a class. @param {string} name */
export function servantClassKey(name) {
  return name.replace(/[\s_-]/gu, "").toLowerCase();
}

/** Unknown future class keys remain as supplied by Atlas. @param {string} name */
export function servantClassLabel(name) {
  const key = servantClassKey(name);
  const mapped = labels.get(key);
  if (mapped) return mapped;
  if (key.startsWith("beast") || key.startsWith("unbeast")) return "Beast";
  return name;
}
