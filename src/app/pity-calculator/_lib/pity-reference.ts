import type { FaqItem } from "~/app/_lib/json-ld";
import {
  paidSummonsPerMulti,
  pullsForTargetProbability,
  quartzPerMulti,
  quartzPerSingle,
  remainingQuartzForTargetPulls,
  summonPityThreshold,
} from "~/app/timeline/_lib/summon-cost";
import {
  standardSoloSsrRate,
  standardSummonRates,
} from "~/app/timeline/_lib/summon-rate";

export type PityReferenceRow = {
  id: string;
  label: string;
  pulls: number;
  quartz: number;
  tickets: number;
  isHardPity: boolean;
};

function formatRatePercent(rate: number): number {
  return Number((rate * 100).toFixed(2));
}

export const soloSsrPercent = formatRatePercent(standardSoloSsrRate);
const singleSrPercent = formatRatePercent(standardSummonRates[1].rate);

function buildMilestoneRow(
  probability: number,
  label: string,
  isHardPity = false,
): PityReferenceRow {
  const pulls = isHardPity
    ? summonPityThreshold
    : pullsForTargetProbability({
        probability,
        rate: standardSoloSsrRate,
        guaranteedAt: summonPityThreshold,
      });
  const quartz = remainingQuartzForTargetPulls({
    quartz: 0,
    tickets: 0,
    targetPulls: pulls,
  });
  return {
    id: label,
    label,
    pulls,
    quartz,
    tickets: quartz / quartzPerSingle,
    isHardPity,
  };
}

const hardPityMilestone = buildMilestoneRow(1, "100% (Hard pity)", true);

export const pityReferenceMilestones: readonly PityReferenceRow[] = [
  buildMilestoneRow(0.25, "25%"),
  buildMilestoneRow(0.5, "50%"),
  buildMilestoneRow(0.75, "75%"),
  buildMilestoneRow(0.9, "90%"),
  hardPityMilestone,
];

const pityQuartz = hardPityMilestone.quartz;
const pityTickets = hardPityMilestone.tickets;

export const pityBonusCaption = `FGO grants 1 bonus roll for every ${paidSummonsPerMulti} standard rolls on the same banner (10+1), which is why ${summonPityThreshold}-pull hard pity costs ${pityQuartz.toLocaleString("en-NZ")} SQ (${pityTickets} tickets) rather than ${(summonPityThreshold * quartzPerSingle).toLocaleString("en-NZ")} SQ.`;

export const pityFaqItems: readonly FaqItem[] = [
  {
    question: "How much Saint Quartz is pity in FGO?",
    answer: `Hard pity triggers on pull ${summonPityThreshold}, which costs ${pityQuartz.toLocaleString("en-NZ")} Saint Quartz (${pityQuartz / quartzPerMulti} multi-rolls) or ${pityTickets} Summon Tickets when counting the 10+1 bonus roll.`,
  },
  {
    question: "Does FGO pity carry over between banners?",
    answer:
      "No. Pity is tracked separately per pickup banner, does not carry over when a banner ends or rotates, and resets as soon as you summon the featured ★5 Servant.",
  },
  {
    question: "How does the 10+1 bonus affect pull count?",
    answer: `Every ${paidSummonsPerMulti} standard rolls (using Saint Quartz or tickets, whether from a ${quartzPerMulti} SQ multi-roll or ${paidSummonsPerMulti} single rolls on the same banner) grant 1 bonus roll (${paidSummonsPerMulti + 1} total summons).`,
  },
  {
    question: "Do ★4 Servants have pity in FGO?",
    answer: `No. Only featured ★5 Servants have ${summonPityThreshold}-pull hard pity. Single ★4 rate-up Servants have a ${singleSrPercent}% rate per pull with no guaranteed ceiling.`,
  },
];
