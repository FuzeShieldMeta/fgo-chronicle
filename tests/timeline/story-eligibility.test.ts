import { describe, expect, it } from "vitest";
import { storyEligibility } from "~/app/timeline/_lib/story-eligibility";
import { storyChapters } from "~/app/timeline/_lib/story-progress";
import {
  createDefaultPlayerForecastProfile,
  parsePlayerForecastProfile,
} from "~/app/timeline/_lib/player-forecast";
import {
  createRewardPreferences,
  resolveRewardInclusion,
  setRewardInclusion,
} from "~/app/timeline/_lib/reward-preferences";
import {
  buildIncomeLedger,
  type IncomeContribution,
} from "~/app/timeline/_lib/income-ledger";

const progress = { mainWarId: 102, optionalWarIds: [] as number[] };
const profile = {
  ...createDefaultPlayerForecastProfile("2026-10-12"),
  storyProgress: progress,
  includeWeeklyMasterMissions: false,
  includeMonthlyManaPrismTickets: false,
};
const reward = {
  id: "login",
  nature: "CONDITIONAL",
  defaultIncluded: true,
  eligibility: "Log in for day 2. Requirement: Clear Olympus.",
};
const resolve = (eligibility: string, mainWarId: number | null = 102) =>
  resolveRewardInclusion(
    { ...reward, eligibility },
    createRewardPreferences(),
    { ...profile, storyProgress: { ...progress, mainWarId } },
  );

describe("story requirement inclusion", () => {
  it("excludes gated income until the selected main story meets its requirement", () => {
    expect(
      resolveRewardInclusion(reward, createRewardPreferences(), profile),
    ).toMatchObject({
      included: false,
      inclusionResolved: false,
      inclusionReason: expect.stringContaining("Olympus") as unknown,
    });
    expect(resolve(reward.eligibility, 306)).toEqual({
      included: true,
      inclusionResolved: true,
    });
    expect(resolve(reward.eligibility, 308)).toEqual({
      included: true,
      inclusionResolved: true,
    });
  });
  it("handles real login requirement and deadline formats", () => {
    for (const text of [
      "Log in for day 2. Requirement: Clear Fuyuki.",
      "Log in for day 9. Requirement: Clear Fuyuki before November 2, 2024 3:59 JST.",
    ]) {
      expect(resolve(text, null)).toMatchObject({
        included: false,
        inclusionResolved: false,
      });
      expect(resolve(text)).toEqual({
        included: true,
        inclusionResolved: true,
      });
    }
  });
  it("does not treat interlude eligibility as interlude completion", () => {
    const optional = {
      ...reward,
      defaultIncluded: false,
      eligibility: "Complete Gareth Interlude 1. Requirement: Clear Fuyuki.",
    };
    expect(
      resolveRewardInclusion(optional, createRewardPreferences(), profile),
    ).toEqual({ included: false, inclusionResolved: false });
    expect(
      resolveRewardInclusion(optional, createRewardPreferences(), {
        ...profile,
        storyProgress: { mainWarId: null, optionalWarIds: [] },
      }),
    ).toMatchObject({
      included: false,
      inclusionResolved: false,
      inclusionReason: expect.stringContaining("not confirmed") as unknown,
    });
  });
  it("keeps optional chapters independent of main story progression", () => {
    const text = "Complete Interlude 1. Requirement: Clear Shinjuku.";
    expect(resolve(text, 404)).toMatchObject({
      included: false,
      inclusionResolved: false,
    });
    expect(
      resolveRewardInclusion(
        { ...reward, eligibility: text },
        createRewardPreferences(),
        {
          ...profile,
          storyProgress: { mainWarId: 404, optionalWarIds: [201] },
        },
      ),
    ).toMatchObject({ included: true });
  });
  it("requires every explicit AND prerequisite and preserves unknown additional conditions", () => {
    expect(resolve("Requirement: Clear Septem & Olympus.")).toMatchObject({
      included: false,
    });
    expect(resolve("Requirement: Clear Septem & Olympus.", 306)).toMatchObject({
      included: true,
    });
    expect(
      resolve("Requirement: Clear Fuyuki & Clear Interlude 1."),
    ).toMatchObject({ included: false, inclusionResolved: false });
    expect(
      resolve("Requirement: Clear Olympus & Clear Interlude 1."),
    ).toMatchObject({
      included: false,
      inclusionReason: expect.stringContaining("not met") as unknown,
    });
  });
  it("does not infer OR, negated, partial chapter or ambiguous identities", () => {
    for (const text of [
      "Clear Section 3 of Olympus.",
      "Clear Lostbelt No.5.",
      "Complete lottery box 6.",
      "Complete event mission 1.",
      "Quest featuring Fuyuki.",
      "Complete 1 qualifying tasks. Mission scope: Act any Main Story quests up to Ordeal Call IV (excluding Epic of Remnant, Heian-kyō and Traum)",
      "Complete event mission 1 and Traum.",
    ]) {
      expect(storyEligibility(text, progress, storyChapters)).toBeNull();
      expect(resolve(text)).toEqual({
        included: true,
        inclusionResolved: true,
      });
    }
    for (const text of [
      "Requirement: Clear Septem or Olympus.",
      "Requirement: Do not clear Olympus.",
      "Requirement: Clear Lostbelt No.5.",
      "Requirement: Clear Fuyuki before clearing Olympus.",
    ]) {
      expect(storyEligibility(text, progress, storyChapters)).toMatchObject({
        completed: null,
      });
      expect(resolve(text)).toMatchObject({
        included: false,
        inclusionResolved: false,
      });
    }
  });
  it("uses exact catalogue aliases, not substring matches", () => {
    expect(resolve("Requirement: Clear S I N.", 303)).toMatchObject({
      included: true,
    });
    expect(resolve("Requirement: Clear Paper Moon.", 402)).toMatchObject({
      included: true,
    });
    expect(resolve("Requirement: Clear Lostbelt No.6.", 308)).toMatchObject({
      included: true,
    });
    expect(
      storyEligibility(
        "Requirement: Clear Avalon le Fae Extra Quest.",
        progress,
        storyChapters,
      ),
    ).toMatchObject({ completed: null });
  });
  it("preserves manual decisions and restores automatic behaviour when cleared", () => {
    const include = setRewardInclusion(
      createRewardPreferences(),
      reward.id,
      true,
    );
    expect(resolveRewardInclusion(reward, include, profile).included).toBe(
      true,
    );
    expect(
      resolveRewardInclusion(
        reward,
        setRewardInclusion(include, reward.id, null),
        profile,
      ).included,
    ).toBe(false);
    expect(
      resolveRewardInclusion(
        { ...reward, eligibility: "Requirement: Clear Fuyuki." },
        setRewardInclusion(createRewardPreferences(), reward.id, false),
        profile,
      ).included,
    ).toBe(false);
  });
  it("preserves existing defaults for profiles without story progress and unrelated rewards", () => {
    expect(
      resolveRewardInclusion(
        reward,
        createRewardPreferences(),
        createDefaultPlayerForecastProfile("2026-10-12"),
      ),
    ).toEqual({ included: true, inclusionResolved: true });
    expect(
      resolveRewardInclusion(
        { ...reward, eligibility: "Exchange 100 Mana Prisms." },
        createRewardPreferences(),
        profile,
      ),
    ).toEqual({ included: true, inclusionResolved: true });
  });
  it("recomputes ledger totals from the same saved progress without changing reward IDs", () => {
    const contribution: IncomeContribution = {
      ...reward,
      itemType: "SAINT_QUARTZ",
      amount: 10,
      expectedAt: new Date("2026-10-13T04:00Z"),
      reviewedAt: null,
      nature: "CONDITIONAL",
      rewardSource: {
        id: "login-source",
        name: "Login reward",
        type: "LOGIN_BONUS",
        status: "PROJECTED",
        evidenceUrl: "https://example.com/reward",
        event: null,
      },
    };
    const input = {
      days: ["2026-10-13"],
      profile,
      contributions: [contribution],
      preferences: createRewardPreferences(),
      catalogue: storyChapters,
      timeZone: "UTC",
    };
    const blocked = buildIncomeLedger(
      input.days,
      input.contributions,
      input.profile,
      input.timeZone,
      input.preferences,
      input.catalogue,
    ).get("2026-10-13:SAINT_QUARTZ")!;
    const savedProfile = parsePlayerForecastProfile(
      JSON.parse(
        JSON.stringify({
          ...profile,
          storyProgress: { mainWarId: 306, optionalWarIds: [] },
        }),
      ),
    )!;
    const allowed = buildIncomeLedger(
      input.days,
      input.contributions,
      savedProfile,
      input.timeZone,
      input.preferences,
      input.catalogue,
    ).get("2026-10-13:SAINT_QUARTZ")!;
    expect(blocked.incomeDelta).toBe(0);
    expect(allowed.incomeDelta).toBe(10);
    expect(allowed.contributions[0]!.id).toBe(reward.id);
    expect(allowed.contributions[0]!.included).toBe(
      resolveRewardInclusion(contribution, input.preferences, savedProfile)
        .included,
    );
  });
});
