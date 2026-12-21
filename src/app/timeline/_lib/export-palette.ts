export type ExportThemePalette = {
  appBarNavy: string;
  appBarGold: string;
  canvasBg: string;
  surfaceL1: string;
  borderL1: string;
  surfaceL2: string;
  divider: string;
  primaryText: string;
  secondaryText: string;
  servantNavy: string;
  summonRail: string;
  summonGold: string;
  sqColor: string;
  fragmentColor: string;
  ticketColor: string;
  positive: string;
  positiveFill: string;
  savingDot: string;
  reserveWarning: string;
  reserveFill: string;
  shortfall: string;
  shortfallFill: string;
  neutralTagBg: string;
  neutralTagText: string;
  maybeTagBg: string;
  maybeTagText: string;
  goldTagBg: string;
  goldTagText: string;
  blueTagBg: string;
  blueTagText: string;
  brandLink: string;
};

export const darkPalette: ExportThemePalette = {
  appBarNavy: "#1d3b66",
  appBarGold: "#d4a94e",
  canvasBg: "#0c1424",
  surfaceL1: "#111c30",
  borderL1: "#2a3f5f",
  surfaceL2: "#1a2942",
  divider: "#2a3f5f",
  primaryText: "#f1f5f9",
  secondaryText: "#94a3b8",
  servantNavy: "#93c5fd",
  summonRail: "#60a5fa",
  summonGold: "#d4a94e",
  sqColor: "#38bdf8",
  fragmentColor: "#c084fc",
  ticketColor: "#fbbf24",
  positive: "#34d399",
  positiveFill: "rgba(52, 211, 153, 0.14)",
  savingDot: "#34d399",
  reserveWarning: "#fbbf24",
  reserveFill: "rgba(251, 191, 36, 0.14)",
  shortfall: "#f87171",
  shortfallFill: "rgba(248, 113, 113, 0.15)",
  neutralTagBg: "#203250",
  neutralTagText: "#cbd5e1",
  maybeTagBg: "rgba(147, 197, 253, 0.14)",
  maybeTagText: "#93c5fd",
  goldTagBg: "rgba(212, 169, 78, 0.16)",
  goldTagText: "#f3d284",
  blueTagBg: "#0e2538",
  blueTagText: "#38bdf8",
  brandLink: "#7dd3fc",
};

export const lightPalette: ExportThemePalette = {
  appBarNavy: "#1d3b66",
  appBarGold: "#d4a94e",
  canvasBg: "#f6f7f9",
  surfaceL1: "#ffffff",
  borderL1: "#cbd5e1",
  surfaceL2: "#f8fafd",
  divider: "#e2e8f0",
  primaryText: "#0f172a",
  secondaryText: "#475569",
  servantNavy: "#1d3b66",
  summonRail: "#1d3b66",
  summonGold: "#c49334",
  sqColor: "#0369a1",
  fragmentColor: "#7e22ce",
  ticketColor: "#b45309",
  positive: "#065f46",
  positiveFill: "rgba(22, 163, 74, 0.12)",
  savingDot: "#16a34a",
  reserveWarning: "#b45309",
  reserveFill: "rgba(180, 83, 9, 0.12)",
  shortfall: "#b91c1c",
  shortfallFill: "rgba(185, 28, 28, 0.1)",
  neutralTagBg: "#e2e8f0",
  neutralTagText: "#334155",
  maybeTagBg: "rgba(29, 59, 102, 0.1)",
  maybeTagText: "#1d3b66",
  goldTagBg: "rgba(212, 169, 78, 0.16)",
  goldTagText: "#92400e",
  blueTagBg: "#f0f9ff",
  blueTagText: "#0369a1",
  brandLink: "#1d3b66",
};

export function rarityTagColours(
  rarity: number | null | undefined,
  palette: Pick<
    ExportThemePalette,
    | "goldTagBg"
    | "goldTagText"
    | "blueTagBg"
    | "blueTagText"
    | "neutralTagBg"
    | "neutralTagText"
  > = lightPalette,
): { bg: string; fg: string } {
  if (rarity === 5) {
    return { bg: palette.goldTagBg, fg: palette.goldTagText };
  }
  if (rarity === 4) {
    return { bg: palette.blueTagBg, fg: palette.blueTagText };
  }
  return { bg: palette.neutralTagBg, fg: palette.neutralTagText };
}
