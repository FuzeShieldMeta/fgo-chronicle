ALTER TABLE "BannerCampaign" ADD COLUMN "eventId" TEXT;
CREATE UNIQUE INDEX "BannerCampaign_eventId_key" ON "BannerCampaign"("eventId");
ALTER TABLE "BannerCampaign" ADD CONSTRAINT "BannerCampaign_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
