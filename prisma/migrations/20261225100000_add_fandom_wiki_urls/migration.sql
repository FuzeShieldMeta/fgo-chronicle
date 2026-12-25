-- Add nullable Fandom Wiki URL and review metadata columns to Event, BannerCampaign, Banner, and Servant.
ALTER TABLE "Event"
  ADD COLUMN "wikiUrl" TEXT,
  ADD COLUMN "wikiUrlReviewedAt" TIMESTAMP(3),
  ADD COLUMN "wikiUrlLocked" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "BannerCampaign"
  ADD COLUMN "wikiUrl" TEXT,
  ADD COLUMN "wikiUrlReviewedAt" TIMESTAMP(3);

ALTER TABLE "Banner"
  ADD COLUMN "wikiUrl" TEXT,
  ADD COLUMN "wikiUrlReviewedAt" TIMESTAMP(3);

ALTER TABLE "Servant"
  ADD COLUMN "wikiUrl" TEXT,
  ADD COLUMN "wikiUrlReviewedAt" TIMESTAMP(3);

-- Enforce strict HTTPS Fandom Wiki URL shape (allows /US subpages and verified #fragment anchors, rejects query strings and unsafe characters).
ALTER TABLE "Event"
  ADD CONSTRAINT "Event_wikiUrl_check" CHECK (
    "wikiUrl" IS NULL OR (
      length("wikiUrl") <= 512 AND
      "wikiUrl" ~ '^https://fategrandorder[.]fandom[.]com/wiki/[^[:space:]<>?"#]+(#[A-Za-z0-9._:%()''/+,!-]+)?$'
    )
  );

ALTER TABLE "BannerCampaign"
  ADD CONSTRAINT "BannerCampaign_wikiUrl_check" CHECK (
    "wikiUrl" IS NULL OR (
      length("wikiUrl") <= 512 AND
      "wikiUrl" ~ '^https://fategrandorder[.]fandom[.]com/wiki/[^[:space:]<>?"#]+(#[A-Za-z0-9._:%()''/+,!-]+)?$'
    )
  );

ALTER TABLE "Banner"
  ADD CONSTRAINT "Banner_wikiUrl_check" CHECK (
    "wikiUrl" IS NULL OR (
      length("wikiUrl") <= 512 AND
      "wikiUrl" ~ '^https://fategrandorder[.]fandom[.]com/wiki/[^[:space:]<>?"#]+(#[A-Za-z0-9._:%()''/+,!-]+)?$'
    )
  );

ALTER TABLE "Servant"
  ADD CONSTRAINT "Servant_wikiUrl_check" CHECK (
    "wikiUrl" IS NULL OR (
      length("wikiUrl") <= 512 AND
      "wikiUrl" ~ '^https://fategrandorder[.]fandom[.]com/wiki/[^[:space:]<>?"#]+(#[A-Za-z0-9._:%()''/+,!-]+)?$'
    )
  );
