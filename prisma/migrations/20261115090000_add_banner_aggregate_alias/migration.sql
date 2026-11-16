ALTER TABLE "BannerSourceIdentity" ADD COLUMN "aggregate" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BannerSourceIdentity" ADD CONSTRAINT "BannerSourceIdentity_aggregate_campaign_check" CHECK (NOT "aggregate" OR "campaignKey" IS NOT NULL);
