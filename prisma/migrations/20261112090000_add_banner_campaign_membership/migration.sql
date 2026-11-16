CREATE TABLE "BannerCampaign" (
  "sourceKey" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "sourceRegion" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BannerCampaign_pkey" PRIMARY KEY ("sourceKey"),
  CONSTRAINT "BannerCampaign_region_check" CHECK ("sourceRegion" IN ('JP', 'NA')),
  CONSTRAINT "BannerCampaign_name_check" CHECK (length(btrim("name")) > 0)
);
ALTER TABLE "BannerSourceIdentity" ADD COLUMN "campaignKey" TEXT;
ALTER TABLE "BannerSourceIdentity" ADD CONSTRAINT "BannerSourceIdentity_campaignKey_fkey"
  FOREIGN KEY ("campaignKey") REFERENCES "BannerCampaign"("sourceKey") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "BannerSourceIdentity_campaignKey_idx" ON "BannerSourceIdentity"("campaignKey");
ALTER TABLE "BannerCampaign" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BannerCampaign" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON "BannerCampaign" FROM PUBLIC;
DO $$
DECLARE api_role TEXT;
BEGIN
  FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON "BannerCampaign" FROM %I', api_role);
  END LOOP;
END $$;
