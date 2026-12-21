import { describe, expect, it } from "vitest";
import { buildFaqPageJsonLd } from "~/app/_lib/json-ld";
import {
  pityBonusCaption,
  pityExplainerBullets,
  pityFaqItems,
  pityReferenceMilestones,
} from "~/app/pity-calculator/_lib/pity-reference";
import {
  pullsForTargetProbability,
  quartzPerSingle,
  remainingQuartzForTargetPulls,
  summonPityThreshold,
} from "~/app/timeline/_lib/summon-cost";
import {
  standardSoloSsrRate,
  standardSummonRates,
} from "~/app/timeline/_lib/summon-rate";

describe("pityReferenceMilestones", () => {
  it("derives every milestone row from summon-cost helpers with hard pity at 330 pulls / 900 SQ", () => {
    const hardPity = pityReferenceMilestones.at(-1);
    expect(hardPity).toMatchObject({
      pulls: summonPityThreshold,
      quartz: 900,
      tickets: 300,
      isHardPity: true,
    });

    const expectedProbabilities = [0.25, 0.5, 0.75, 0.9] as const;
    expectedProbabilities.forEach((probability, index) => {
      const row = pityReferenceMilestones[index]!;
      const expectedPulls = pullsForTargetProbability({
        probability,
        rate: standardSoloSsrRate,
        guaranteedAt: summonPityThreshold,
      });
      const expectedQuartz = remainingQuartzForTargetPulls({
        quartz: 0,
        tickets: 0,
        targetPulls: expectedPulls,
      });
      expect(row.pulls).toBe(expectedPulls);
      expect(row.quartz).toBe(expectedQuartz);
      expect(row.tickets).toBe(expectedQuartz / quartzPerSingle);
      expect(row.isHardPity).toBe(false);
    });
  });

  it("explains 10+1 bonus and uses the current solo 4★ rate (2.1%) consistently", () => {
    const soloSrPercent = Number(
      (standardSummonRates[1].rate * 100).toFixed(2),
    );
    expect(pityBonusCaption).toContain("900 SQ");
    expect(pityBonusCaption).toContain("990 SQ");
    expect(pityExplainerBullets).toHaveLength(4);
    expect(pityExplainerBullets.join(" ")).toContain(`${soloSrPercent}%`);
  });

  it("produces valid FAQPage JSON-LD matching visible FAQ items verbatim", () => {
    const jsonLd = buildFaqPageJsonLd(pityFaqItems);
    expect(jsonLd["@type"]).toBe("FAQPage");
    expect(jsonLd.mainEntity).toHaveLength(pityFaqItems.length);
    jsonLd.mainEntity.forEach((entity, index) => {
      expect(entity.name).toBe(pityFaqItems[index]!.question);
      expect(entity.acceptedAnswer.text).toBe(pityFaqItems[index]!.answer);
    });
  });
});
