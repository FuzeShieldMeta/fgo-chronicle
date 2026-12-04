import { z } from "zod";

export const paidBannerPoolSchema = z.object({
  poolId: z.string().trim().min(1),
  label: z.string().trim().min(1),
  groupTag: z.string().trim().min(1).optional(),
  slotIndex: z.number().int().positive().optional(),
  allowedClasses: z.array(z.string().trim().min(1)).optional(),
  ssrServantIds: z.array(z.number().int().positive()).min(1),
  srServantIds: z.array(z.number().int().positive()).optional(),
});

export const paidBannerCampaignSchema = z
  .object({
    campaignKey: z.string().trim().min(1),
    name: z.string().trim().min(1),
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true }),
    status: z.enum(["PROJECTED", "CURATED", "OFFICIAL"]).default("PROJECTED"),
    sourceRegion: z.enum(["JP", "NA"]).default("JP"),
    format: z.enum(["LUCKY_BAG", "DESTINY_ORDER"]),
    paidSqCost: z.union([z.literal(15), z.literal(30)]),
    maxSummons: z.number().int().positive().default(1),
    guaranteedSsrCount: z.number().int().positive().default(1),
    siblingGroupKey: z.string().trim().min(1).optional(),
    pools: z.array(paidBannerPoolSchema),
    sourceUrl: z.string().url(),
  })
  .superRefine((campaign, ctx) => {
    if (campaign.format === "DESTINY_ORDER" && campaign.pools.length > 0) {
      const indices = campaign.pools.map((p) => p.slotIndex);
      if (indices.some((idx) => idx === undefined)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "DESTINY_ORDER pools must define slotIndex (1..K).",
          path: ["pools"],
        });
      }
    }
  });

export const reviewedPaidBannersManifestSchema = z.object({
  version: z.literal(1),
  campaigns: z.array(paidBannerCampaignSchema),
});

export type PaidBannerPoolManifest = z.infer<typeof paidBannerPoolSchema>;
export type PaidBannerCampaignManifest = z.infer<
  typeof paidBannerCampaignSchema
>;
export type ReviewedPaidBannersManifest = z.infer<
  typeof reviewedPaidBannersManifestSchema
>;
