import { plannerChangesLimits } from "./planner-changes";

export function slugifyServantName(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "servant";
}

export function servantSlug(id: number, name: string): string {
  return `${id}-${slugifyServantName(name)}`;
}

export function servantPath(id: number, name: string): string {
  return `/servants/${servantSlug(id, name)}`;
}

export function parseServantSlugId(slug: string): number | null {
  const match = /^([1-9]\d*)(?:-|$)/.exec(slug);
  if (!match?.[1]) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) &&
    id > 0 &&
    id <= plannerChangesLimits.maximumServantId
    ? id
    : null;
}
